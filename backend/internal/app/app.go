package app

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"runtime/debug"
	"strings"
	"time"

	chimiddleware "github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"
	"github.com/golang-migrate/migrate/v4"
	"github.com/golang-migrate/migrate/v4/database/postgres"
	_ "github.com/golang-migrate/migrate/v4/source/file"
	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib"
	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"
	_ "go.uber.org/automaxprocs"

	"github.com/go-chi/chi/v5"

	backendauth "github.com/kana-consultant/kantor/backend/internal/auth"
	"github.com/kana-consultant/kantor/backend/internal/config"
	"github.com/kana-consultant/kantor/backend/internal/docgen"
	adminhandler "github.com/kana-consultant/kantor/backend/internal/handler/admin"
	authhandler "github.com/kana-consultant/kantor/backend/internal/handler/auth"
	fileshandler "github.com/kana-consultant/kantor/backend/internal/handler/files"
	hrishandler "github.com/kana-consultant/kantor/backend/internal/handler/hris"
	invoicehandler "github.com/kana-consultant/kantor/backend/internal/handler/invoice"
	legalhandler "github.com/kana-consultant/kantor/backend/internal/handler/legal"
	marketinghandler "github.com/kana-consultant/kantor/backend/internal/handler/marketing"
	notificationshandler "github.com/kana-consultant/kantor/backend/internal/handler/notifications"
	operationalhandler "github.com/kana-consultant/kantor/backend/internal/handler/operational"
	todayhandler "github.com/kana-consultant/kantor/backend/internal/handler/today"
	wahandler "github.com/kana-consultant/kantor/backend/internal/handler/whatsapp"
	"github.com/kana-consultant/kantor/backend/internal/mail"
	"github.com/kana-consultant/kantor/backend/internal/mcp"
	"github.com/kana-consultant/kantor/backend/internal/metrics"
	platformmiddleware "github.com/kana-consultant/kantor/backend/internal/middleware"
	"github.com/kana-consultant/kantor/backend/internal/rbac"
	auditrepo "github.com/kana-consultant/kantor/backend/internal/repository/audit"
	authrepo "github.com/kana-consultant/kantor/backend/internal/repository/auth"
	hrisrepo "github.com/kana-consultant/kantor/backend/internal/repository/hris"
	invoicerepo "github.com/kana-consultant/kantor/backend/internal/repository/invoice"
	legalrepo "github.com/kana-consultant/kantor/backend/internal/repository/legal"
	marketingrepo "github.com/kana-consultant/kantor/backend/internal/repository/marketing"
	notificationsrepo "github.com/kana-consultant/kantor/backend/internal/repository/notifications"
	operationalrepo "github.com/kana-consultant/kantor/backend/internal/repository/operational"
	todayrepo "github.com/kana-consultant/kantor/backend/internal/repository/today"
	warepo "github.com/kana-consultant/kantor/backend/internal/repository/whatsapp"
	"github.com/kana-consultant/kantor/backend/internal/response"
	"github.com/kana-consultant/kantor/backend/internal/security"
	auditservice "github.com/kana-consultant/kantor/backend/internal/service/audit"
	authservice "github.com/kana-consultant/kantor/backend/internal/service/auth"
	filesservice "github.com/kana-consultant/kantor/backend/internal/service/files"
	hrisservice "github.com/kana-consultant/kantor/backend/internal/service/hris"
	invoiceservice "github.com/kana-consultant/kantor/backend/internal/service/invoice"
	legalservice "github.com/kana-consultant/kantor/backend/internal/service/legal"
	marketingservice "github.com/kana-consultant/kantor/backend/internal/service/marketing"
	notificationsservice "github.com/kana-consultant/kantor/backend/internal/service/notifications"
	operationalservice "github.com/kana-consultant/kantor/backend/internal/service/operational"
	todayservice "github.com/kana-consultant/kantor/backend/internal/service/today"
	waservice "github.com/kana-consultant/kantor/backend/internal/service/whatsapp"
	"github.com/kana-consultant/kantor/backend/internal/tenant"
)

type App struct {
	cfg                  config.Config
	db                   *pgxpool.Pool
	router               http.Handler
	backgroundCancel     context.CancelFunc
	permissionCache      *rbac.PermissionCache
	tenantResolver       *tenant.Resolver
	metrics              *metrics.Registry
	accessTokenBlacklist *backendauth.AccessTokenBlacklist
	// auditRepository backs the opt-in audit_logs redaction scrub of
	// existing rows, a background job (see auditScrubJob).
	auditRepository *auditrepo.Repository
	// legalHandler serves /operational/legal-documents and legal-parties.
	legalHandler *legalhandler.Handler
	// debtsHandler serves /hris/debts (Kasbon).
	debtsHandler *hrishandler.DebtsHandler
	// projectContractsHandler serves the contract, revisions and timeline of a
	// project under /operational/projects/{projectID}.
	projectContractsHandler *operationalhandler.ProjectContractsHandler
	// todayHandler serves /today, one person's work across the modules.
	todayHandler *todayhandler.Handler
	// invoicesHandler serves /operational/client-invoices.
	invoicesHandler *invoicehandler.Handler
	// publicLeadsHandler serves /public/leads: the website contact form intake.
	publicLeadsHandler *marketinghandler.PublicLeadsHandler
}

// maxCatchUpMinutes bounds how far back minutesSince goes, so a laptop that
// slept or a stalled process does not replay hours of schedules.
const maxCatchUpMinutes = 60

// minutesSince returns the clock minutes after last, up to and including now's.
// A zero last yields only the current minute.
func minutesSince(last time.Time, now time.Time) []time.Time {
	current := now.Truncate(time.Minute)
	if last.IsZero() || current.Sub(last) > maxCatchUpMinutes*time.Minute {
		return []time.Time{current}
	}
	var minutes []time.Time
	for minute := last.Add(time.Minute); !minute.After(current); minute = minute.Add(time.Minute) {
		minutes = append(minutes, minute)
	}
	return minutes
}

// setSessionTimezone makes CURRENT_DATE and timestamp-to-date casts follow the
// business time zone; the server default (usually UTC) would be a day behind
// until 07:00 in Jakarta. A time zone set in DATABASE_URL wins.
func setSessionTimezone(params map[string]string, location *time.Location) {
	if location == nil {
		return
	}
	for key := range params {
		if strings.EqualFold(key, "timezone") {
			return
		}
	}
	params["timezone"] = location.String()
}

func New(ctx context.Context, cfg config.Config) (*App, error) {
	// Pool tuning rationale:
	//   MaxConns=25 — TenantMiddleware holds 1 conn per HTTP request for the
	//   full handler lifetime, plus background schedulers acquire conns per
	//   tenant. Default of 4 (pgxpool's hardcoded default — NumCPU is NOT
	//   consulted) drains immediately under any real traffic.
	//   MaxConnLifetime=30m — recycle to prevent leaks from long-lived conns.
	//   MaxConnIdleTime=5m  — release idle conns so we don't hold all 25 forever.
	//   HealthCheckPeriod=1m — proactive ping catches network partitions.
	// Override in production via DATABASE_URL ?pool_max_conns=N for tuning.
	poolConfig, err := pgxpool.ParseConfig(cfg.DatabaseURL)
	if err != nil {
		return nil, fmt.Errorf("parse pool config: %w", err)
	}
	if poolConfig.MaxConns < 25 {
		poolConfig.MaxConns = 25
	}
	if poolConfig.MinConns < 2 {
		poolConfig.MinConns = 2
	}
	if poolConfig.MaxConnLifetime == 0 {
		poolConfig.MaxConnLifetime = 30 * time.Minute
	}
	if poolConfig.MaxConnIdleTime == 0 {
		poolConfig.MaxConnIdleTime = 5 * time.Minute
	}
	if poolConfig.HealthCheckPeriod == 0 {
		poolConfig.HealthCheckPeriod = 1 * time.Minute
	}

	setSessionTimezone(poolConfig.ConnConfig.RuntimeParams, cfg.Location)

	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		return nil, fmt.Errorf("create pgx pool: %w", err)
	}

	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping database: %w", err)
	}

	if err := runMigrations(cfg.DatabaseURL); err != nil {
		pool.Close()
		return nil, fmt.Errorf("run migrations: %w", err)
	}

	if err := ensureRuntimeDirectories(cfg); err != nil {
		pool.Close()
		return nil, fmt.Errorf("prepare runtime directories: %w", err)
	}

	tenantResolver := tenant.NewResolver(pool)

	// Seed all tenants from env (TENANTS=name|slug|domains;...).
	// Runs as superuser — no RLS needed for global tables.
	if err := seedTenants(ctx, pool, cfg.Tenants, cfg.WAHADefaults); err != nil {
		pool.Close()
		return nil, fmt.Errorf("seed tenants: %w", err)
	}

	// Seed RBAC defaults, finance categories, WA templates and the campaign
	// stage columns per tenant (tenant_defaults.go).
	if err := platformmiddleware.ForEachTenant(ctx, pool, newTenantDefaultsSeeder(pool).seed); err != nil {
		pool.Close()
		return nil, fmt.Errorf("seed per-tenant defaults: %w", err)
	}

	auditRepository := auditrepo.NewRepository(pool)
	auditService := auditservice.NewService(auditRepository)

	authRepository := authrepo.New(pool)
	// Short TTL — a revoked token / deactivated user must lose access in seconds,
	// not minutes. Mutating endpoints (role change, deactivate, password change,
	// password reset) explicitly call Invalidate() but the TTL is the safety net.
	permissionCache := rbac.NewPermissionCache(pool, 60*time.Second)
	var previousKeys []string
	if cfg.DataEncryptionKeyPrevious != "" {
		previousKeys = append(previousKeys, cfg.DataEncryptionKeyPrevious)
	}
	encrypter, err := security.NewEncrypter(cfg.DataEncryptionKey, previousKeys...)
	if err != nil {
		pool.Close()
		return nil, fmt.Errorf("configure data encryption: %w", err)
	}
	// used by both auth & hris; bank account numbers are encrypted at rest.
	employeesRepository := hrisrepo.NewEmployeesRepository(pool, encrypter)
	employeesRepository.SetClearBankAccountPlaintext(cfg.DataMaintenance.BankAccountClearPlaintext)
	// Encrypt bank account numbers into the new column (per tenant,
	// idempotent, counts only in the log). Additive by default: existing
	// values are not changed. The opt-in audit_logs scrub runs in the
	// background once the server is up (startBackgroundJobs).
	runDataHardening(ctx, pool, employeesRepository, cfg.DataMaintenance)
	accessTokenBlacklist := backendauth.NewAccessTokenBlacklist(time.Minute)
	authService := authservice.New(authRepository, employeesRepository, cfg, permissionCache, encrypter, accessTokenBlacklist)
	patService := authservice.NewPATService(authRepository)
	oauthService := authservice.NewOAuthService(authRepository, authService)

	projectsRepository := operationalrepo.NewProjectsRepository(pool)
	kanbanRepository := operationalrepo.NewKanbanRepository(pool)
	kanbanTaskFieldRepository := operationalrepo.NewKanbanTaskFieldRepository(pool)
	operationalOverviewRepository := operationalrepo.NewOverviewRepository(pool)
	trackerRepository := operationalrepo.NewTrackerRepository(pool)
	trackerReminderRepository := operationalrepo.NewTrackerReminderRepository(pool)
	discordReminderRepository := operationalrepo.NewDiscordReminderRepository(pool)
	vpsRepository := operationalrepo.NewVPSRepository(pool)
	domainRepository := operationalrepo.NewDomainRepository(pool)
	departmentsRepository := hrisrepo.NewDepartmentsRepository(pool)
	compensationRepository := hrisrepo.NewCompensationRepository(pool)
	compensationPolicyRepository := hrisrepo.NewCompensationPolicyRepository(pool)
	financeRepository := hrisrepo.NewFinanceRepository(pool)
	reimbursementsRepository := hrisrepo.NewReimbursementsRepository(pool)
	subscriptionsRepository := hrisrepo.NewSubscriptionsRepository(pool)
	hrisOverviewRepository := hrisrepo.NewOverviewRepository(pool)
	documentSequencesRepository := hrisrepo.NewDocumentSequencesRepository(pool)
	hrProfilesRepository := hrisrepo.NewHRProfilesRepository(pool, documentSequencesRepository)
	payslipsRepository := hrisrepo.NewPayslipsRepository(pool, encrypter)
	contractsRepository := hrisrepo.NewContractsRepository(pool, encrypter)
	documentRecipientsRepository := hrisrepo.NewDocumentRecipientsRepository(pool)
	campaignsRepository := marketingrepo.NewCampaignsRepository(pool)
	adsMetricsRepository := marketingrepo.NewAdsMetricsRepository(pool)
	leadsRepository := marketingrepo.NewLeadsRepository(pool)
	marketingOverviewRepository := marketingrepo.NewOverviewRepository(pool)
	notificationsRepository := notificationsrepo.New(pool)

	projectsService := operationalservice.NewProjectsService(projectsRepository, kanbanRepository)
	kanbanService := operationalservice.NewKanbanService(kanbanRepository, projectsRepository)
	kanbanService.SetTaskFieldRepository(kanbanTaskFieldRepository)
	operationalOverviewService := operationalservice.NewOverviewService(operationalOverviewRepository)
	trackerService := operationalservice.NewTrackerService(trackerRepository, cfg.TrackerRetentionDays)
	employeesService := hrisservice.NewEmployeesService(employeesRepository)
	employeesService.SetAuthRepo(authRepository)
	departmentsService := hrisservice.NewDepartmentsService(departmentsRepository, employeesRepository)
	payrollCache := hrisservice.NewPayrollCache(5 * time.Minute)
	compensationService := hrisservice.NewCompensationService(compensationRepository, employeesRepository, encrypter, payrollCache)
	compensationPolicyService := hrisservice.NewCompensationPolicyService(compensationPolicyRepository, encrypter)
	financeService := hrisservice.NewFinanceService(financeRepository)
	notificationsService := notificationsservice.New(notificationsRepository)
	reimbursementsService := hrisservice.NewReimbursementsService(reimbursementsRepository, employeesRepository, authRepository, notificationsService, financeService)
	subscriptionsService := hrisservice.NewSubscriptionsService(subscriptionsRepository, employeesRepository, encrypter, financeService)
	hrisOverviewService := hrisservice.NewOverviewService(hrisOverviewRepository, employeesRepository, encrypter, payrollCache)
	hrProfilesService := hrisservice.NewHRProfilesService(hrProfilesRepository, employeesRepository, encrypter)
	companyProfileService := authservice.NewCompanyProfileService(authRepository, cfg.UploadsDir)

	// Document engine: DOCX render + LibreOffice PDF, rendered in the
	// background by the document worker. Document kinds (payslips,
	// contracts) register their handlers on documentWorker.
	pdfConverter := docgen.NewConverter(docgen.ConverterConfig{
		Bin:        cfg.Documents.SofficeBin,
		ProfileDir: cfg.Documents.LOProfileDir,
		Timeout:    cfg.Documents.RenderTimeout,
	})
	documentStore := hrisservice.NewDocumentStore(cfg.UploadsDir, encrypter)
	campaignsService := marketingservice.NewCampaignsService(campaignsRepository, authRepository, notificationsService)
	adsMetricsService := marketingservice.NewAdsMetricsService(adsMetricsRepository)
	leadsService := marketingservice.NewLeadsService(leadsRepository, authRepository, notificationsService)
	marketingOverviewService := marketingservice.NewOverviewService(marketingOverviewRepository)
	debtsRepository := hrisrepo.NewDebtsRepository(pool)
	debtsService := hrisservice.NewDebtsService(debtsRepository, employeesRepository)
	debtsService.SetNotifications(notificationsService, authRepository)
	filesService := filesservice.New(cfg.UploadsDir, reimbursementsRepository, campaignsRepository, employeesRepository, debtsRepository)

	// WhatsApp Broadcast (per-tenant: client loaded from DB config on demand)
	waRepository := warepo.New(pool)
	whatsappService := waservice.NewService(waRepository, cfg, notificationsService)
	emailDeliveryService := notificationsservice.NewEmailDeliveryService(authRepository, waRepository, encrypter, cfg)

	// Documents-only Gmail path (payslips, contracts, admin test email). The
	// Resend path above keeps password reset + notifications.
	emailDeliveriesRepository := notificationsrepo.NewEmailDeliveriesRepository(pool)
	documentMailService := authservice.NewDocumentMailService(
		authRepository,
		emailDeliveriesRepository,
		notificationsService,
		mail.NewGmailSender(documentMailCaptureAddr(ctx, cfg)),
		encrypter,
	)
	documentMailService.SetPDFStatus(cfg.Documents.PDFEnabled(), cfg.Documents.SofficeSource)

	trackerReminderService := operationalservice.NewTrackerReminderService(trackerReminderRepository, notificationsRepository, whatsappService)
	discordReminderService := operationalservice.NewDiscordReminderService(discordReminderRepository)
	vpsService := operationalservice.NewVPSService(vpsRepository)
	vpsMonitorService := operationalservice.NewVPSMonitorService(vpsRepository, notificationsRepository, authRepository, pool)
	domainService := operationalservice.NewDomainService(domainRepository)
	domainMonitorService := operationalservice.NewDomainMonitorService(domainRepository, notificationsRepository, authRepository, pool)
	documentWorker := hrisservice.NewDocumentWorker(pool, auditService, pdfConverter, documentStore)
	logDocumentEngine(ctx, cfg.Documents)
	if err := documentWorker.Register(hrisservice.NewPayslipRenderHandler(payslipsRepository, encrypter, companyProfileService)); err != nil {
		pool.Close()
		return nil, fmt.Errorf("register payslip renderer: %w", err)
	}
	if err := documentWorker.Register(hrisservice.NewContractRenderHandler(contractsRepository, encrypter)); err != nil {
		pool.Close()
		return nil, fmt.Errorf("register contract renderer: %w", err)
	}

	// Payslips and contracts share the document mailer: recipient
	// resolution, double-send guard, background batches.
	documentMailer := hrisservice.NewDocumentMailer(documentMailService, emailDeliveriesRepository, documentRecipientsRepository, companyProfileService, auditService, cfg.Documents.AllowDocxSend)
	payslipsService := hrisservice.NewPayslipsService(payslipsRepository, compensationService, hrProfilesService, companyProfileService, documentWorker, documentStore, documentMailer, encrypter)
	contractsService := hrisservice.NewContractsService(contractsRepository, documentSequencesRepository, compensationService, hrProfilesService, companyProfileService, documentWorker, documentStore, documentMailer, encrypter)
	// The active contract gives a payslip its status kerja and jabatan.
	payslipsService.SetContractSource(contractsService)

	// Dokumen Legal (Operasional): agreements with outside parties, on the
	// same worker, encrypted storage, numbering and document mailer.
	legalService := legalservice.NewService(legalrepo.NewPartiesRepository(pool), legalrepo.NewDocumentsRepository(pool), documentSequencesRepository, companyProfileService, emailDeliveriesRepository, documentWorker, documentStore, documentMailer, encrypter)
	invoicesService := invoiceservice.NewService(invoicerepo.New(pool), documentSequencesRepository, companyProfileService, emailDeliveriesRepository, documentMailer, authRepository, notificationsService)
	if err := documentWorker.Register(legalservice.NewRenderHandler(legalService)); err != nil {
		pool.Close()
		return nil, fmt.Errorf("register legal document renderer: %w", err)
	}

	// Wire event triggers
	kanbanService.SetTaskAssignNotifier(whatsappService)
	leadsService.SetWhatsApp(whatsappService)
	kanbanService.SetTaskAssignNotifier(emailDeliveryService)
	reimbursementsService.SetWANotifier(whatsappService)
	reimbursementsService.SetWANotifier(emailDeliveryService)
	reimbursementsService.SetReminderWASender(whatsappService)
	reimbursementsService.SetReminderEmailSender(emailDeliveryService)

	application := &App{
		cfg:                  cfg,
		db:                   pool,
		permissionCache:      permissionCache,
		tenantResolver:       tenantResolver,
		metrics:              metrics.NewRegistry(),
		accessTokenBlacklist: accessTokenBlacklist,
		auditRepository:      auditRepository,
		legalHandler:         legalhandler.NewHandler(legalService),
		debtsHandler:         hrishandler.NewDebtsHandler(debtsService, cfg.UploadsDir),
		projectContractsHandler: operationalhandler.NewProjectContractsHandler(
			operationalservice.NewProjectContractsService(projectsRepository, notificationsService)),
		invoicesHandler:    invoicehandler.NewHandler(invoicesService),
		todayHandler:       todayhandler.New(todayservice.New(todayrepo.New(pool), leadsService)),
		publicLeadsHandler: marketinghandler.NewPublicLeadsHandler(leadsService, cfg.JWTSecret),
	}
	router, err := application.buildRouter(
		auditService,
		authService,
		documentMailService,
		companyProfileService,
		patService,
		oauthService,
		adminhandler.NewAuditLogsHandler(auditService),
		operationalhandler.NewOverviewHandler(operationalOverviewService),
		operationalhandler.NewProjectsHandler(projectsService, kanbanService, projectsRepository, authRepository),
		operationalhandler.NewKanbanHandler(kanbanService),
		operationalhandler.NewTrackerHandler(trackerService),
		operationalhandler.NewTrackerReminderHandler(trackerReminderService),
		operationalhandler.NewDiscordReminderHandler(discordReminderService),
		operationalhandler.NewVPSHandler(vpsService),
		operationalhandler.NewDomainHandler(domainService),
		hrishandler.NewOverviewHandler(hrisOverviewService),
		hrishandler.NewEmployeesHandler(employeesService, compensationService, cfg.UploadsDir, authRepository),
		hrishandler.NewHRProfilesHandler(hrProfilesService),
		hrishandler.NewPayslipsHandler(payslipsService),
		hrishandler.NewContractsHandler(contractsService),
		hrishandler.NewEmailDeliveriesHandler(documentMailer),
		hrishandler.NewDepartmentsHandler(departmentsService),
		hrishandler.NewCompensationHandler(compensationService),
		hrishandler.NewCompensationPolicyHandler(compensationPolicyService),
		hrishandler.NewFinanceHandler(financeService, authRepository),
		hrishandler.NewReimbursementsHandler(reimbursementsService, cfg.UploadsDir, authRepository),
		hrishandler.NewSubscriptionsHandler(subscriptionsService, authRepository),
		marketinghandler.NewOverviewHandler(marketingOverviewService),
		marketinghandler.NewCampaignsHandler(campaignsService, cfg.UploadsDir, authRepository),
		marketinghandler.NewAdsMetricsHandler(adsMetricsService, authRepository),
		marketinghandler.NewLeadsHandler(leadsService, authRepository),
		notificationshandler.New(notificationsService),
		fileshandler.New(filesService),
		wahandler.New(whatsappService),
	)
	if err != nil {
		pool.Close()
		return nil, fmt.Errorf("build router: %w", err)
	}
	application.router = router
	application.startBackgroundJobs(authService, subscriptionsService, trackerService, trackerReminderService, discordReminderService, reimbursementsService, whatsappService, emailDeliveryService, vpsMonitorService, domainMonitorService, documentWorker, documentMailer, leadsService, invoicesService)

	return application, nil
}

func (a *App) Router() http.Handler {
	return a.router
}

func (a *App) DB() *pgxpool.Pool {
	return a.db
}

func (a *App) Close() {
	if a.backgroundCancel != nil {
		a.backgroundCancel()
	}
	if a.accessTokenBlacklist != nil {
		a.accessTokenBlacklist.Stop()
	}
	if a.db != nil {
		a.db.Close()
	}
}

func (a *App) buildRouter(
	auditService *auditservice.Service,
	authService *authservice.Service,
	documentMailService *authservice.DocumentMailService,
	companyProfileService *authservice.CompanyProfileService,
	patService *authservice.PATService,
	oauthService *authservice.OAuthService,
	auditLogsHandler *adminhandler.AuditLogsHandler,
	operationalOverviewHandler *operationalhandler.OverviewHandler,
	projectsHandler *operationalhandler.ProjectsHandler,
	kanbanHandler *operationalhandler.KanbanHandler,
	trackerHandler *operationalhandler.TrackerHandler,
	trackerReminderHandler *operationalhandler.TrackerReminderHandler,
	discordReminderHandler *operationalhandler.DiscordReminderHandler,
	vpsHandler *operationalhandler.VPSHandler,
	domainHandler *operationalhandler.DomainHandler,
	hrisOverviewHandler *hrishandler.OverviewHandler,
	employeesHandler *hrishandler.EmployeesHandler,
	hrProfilesHandler *hrishandler.HRProfilesHandler,
	payslipsHandler *hrishandler.PayslipsHandler,
	contractsHandler *hrishandler.ContractsHandler,
	emailDeliveriesHandler *hrishandler.EmailDeliveriesHandler,
	departmentsHandler *hrishandler.DepartmentsHandler,
	compensationHandler *hrishandler.CompensationHandler,
	compensationPolicyHandler *hrishandler.CompensationPolicyHandler,
	financeHandler *hrishandler.FinanceHandler,
	reimbursementsHandler *hrishandler.ReimbursementsHandler,
	subscriptionsHandler *hrishandler.SubscriptionsHandler,
	marketingOverviewHandler *marketinghandler.OverviewHandler,
	campaignsHandler *marketinghandler.CampaignsHandler,
	adsMetricsHandler *marketinghandler.AdsMetricsHandler,
	leadsHandler *marketinghandler.LeadsHandler,
	notificationsHandler *notificationshandler.Handler,
	filesHandler *fileshandler.Handler,
	waHandler *wahandler.Handler,
) (http.Handler, error) {
	router := chi.NewRouter()
	authHandler := authhandler.New(authService, a.cfg)
	authHandler.SetDocumentMailService(documentMailService)
	authHandler.SetCompanyProfileService(companyProfileService)
	patHandler := authhandler.NewPATHandler(patService)
	oauthHandler := authhandler.NewOAuthHandler(oauthService)

	clientIPMiddleware, err := platformmiddleware.NewClientIPMiddleware(a.cfg.TrustedProxyCIDRs)
	if err != nil {
		return nil, err
	}

	router.Use(chimiddleware.RequestID)
	router.Use(clientIPMiddleware)
	// otelhttp opens a server span for every request and stitches it into
	// the W3C traceparent context propagated by upstream callers.
	router.Use(func(next http.Handler) http.Handler {
		return otelhttp.NewHandler(next, "http.request")
	})
	router.Use(platformmiddleware.AccessLogger)
	router.Use(a.metrics.Middleware)
	router.Use(chimiddleware.Recoverer)
	router.Use(platformmiddleware.AuditMiddleware(auditService))
	router.Use(platformmiddleware.MaxBodySizeByPath(1<<20, map[string]int64{ // 1 MB default for JSON endpoints
		"/api/v1/tracker/entries/batch": 10 << 20, // the extension's whole offline queue
	}))
	router.Use(platformmiddleware.LoggingMiddleware)
	appCORS := cors.Handler(cors.Options{
		AllowedOrigins:   a.cfg.CORSOrigins,
		AllowedMethods:   []string{http.MethodGet, http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete, http.MethodOptions},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type", "X-Requested-With", "X-Csrf-Token"},
		ExposedHeaders:   []string{"Link"},
		AllowCredentials: true,
		MaxAge:           300,
	})
	// The public intake routes are called from the tenant's own websites, on
	// other origins. They take no credentials and read no cookies, so any
	// origin may call them; credentialed requests stay limited to CORSOrigins.
	publicCORS := cors.Handler(cors.Options{
		AllowedOrigins:   []string{"*"},
		AllowedMethods:   []string{http.MethodPost, http.MethodOptions},
		AllowedHeaders:   []string{"Accept", "Content-Type", "X-Requested-With"},
		AllowCredentials: false,
		MaxAge:           600,
	})
	router.Use(func(next http.Handler) http.Handler {
		app, public := appCORS(next), publicCORS(next)
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.HasPrefix(r.URL.Path, publicAPIPrefix) {
				public.ServeHTTP(w, r)
				return
			}
			app.ServeHTTP(w, r)
		})
	})

	// Prometheus scraping endpoint. No auth so a sidecar / kube probe can hit
	// it; protect at the network layer (allowlist) if the deployment exposes
	// the backend directly.
	router.Handle("/metrics", a.metrics.Handler())

	// Health checks are outside tenant middleware — no Host header required.
	router.Get("/healthz", func(w http.ResponseWriter, r *http.Request) {
		response.WriteJSON(w, http.StatusOK, map[string]string{
			"status": "ok",
		}, nil)
	})
	router.Get("/readyz", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if err := a.db.Ping(ctx); err != nil {
			response.WriteError(w, http.StatusServiceUnavailable, "DB_UNHEALTHY", "Database is not reachable", nil)
			return
		}
		response.WriteJSON(w, http.StatusOK, map[string]string{
			"status": "ok",
		}, nil)
	})

	// All API routes require tenant resolution from the Host header.
	router.Group(func(tenanted chi.Router) {
		tenanted.Use(platformmiddleware.TenantMiddleware(a.db, a.tenantResolver))

		// OAuth 2.1 authorization server for MCP remote connectors (public).
		tenanted.Get("/.well-known/oauth-authorization-server", oauthHandler.AuthorizationServerMetadata)
		tenanted.Get("/.well-known/oauth-protected-resource", oauthHandler.ProtectedResourceMetadata)
		tenanted.With(platformmiddleware.NewIPRateLimit(10, time.Minute,
			"RATE_LIMITED", "Too many client registration attempts. Try again later.",
		)).Post("/oauth/register", oauthHandler.Register)
		tenanted.With(platformmiddleware.NewIPRateLimit(20, time.Minute,
			"RATE_LIMITED", "Too many authorization requests. Try again later.",
		)).Get("/oauth/authorize", oauthHandler.Authorize)
		tenanted.With(platformmiddleware.NewIPRateLimit(20, time.Minute,
			"RATE_LIMITED", "Too many token requests. Try again later.",
		)).Post("/oauth/token", oauthHandler.Token)

		tenanted.Route("/api/v1", func(r chi.Router) {
			r.Route("/auth", authHandler.RegisterRoutes)
			r.Get("/health", func(w http.ResponseWriter, r *http.Request) {
				response.WriteJSON(w, http.StatusOK, map[string]string{
					"status": "ok",
				}, nil)
			})
			if a.publicLeadsHandler != nil {
				r.Route("/public/leads", a.publicLeadsHandler.RegisterRoutes)
			}

			r.Group(func(protected chi.Router) {
				protected.Use(platformmiddleware.AuthMiddleware(authService.ParseAccessToken, a.permissionCache.Load, a.accessTokenBlacklist, patService.Authenticate))
				// Per-user throttle so a single compromised token cannot hammer
				// expensive endpoints (e.g. HRIS overview, exports). 240 req/min
				// is high enough to leave normal UI navigation untouched.
				protected.Use(platformmiddleware.NewUserRateLimit(240, time.Minute,
					"AUTH_RATE_LIMITED",
					"Terlalu banyak request. Coba lagi sebentar.",
				))
				protected.Get("/auth/me", authHandler.Me)
				if a.todayHandler != nil {
					protected.Get("/today", a.todayHandler.Get)
				}
				protected.Put("/auth/client-context", authHandler.UpdateClientContext)
				protected.Get("/auth/profile", authHandler.GetProfile)
				protected.Put("/auth/profile", authHandler.UpdateProfile)
				protected.Put("/auth/profile/email", authHandler.ChangeEmail)
				protected.Post("/auth/profile/avatar", authHandler.UploadProfileAvatar)
				protected.Post("/auth/change-password", authHandler.ChangePassword)
				protected.Route("/auth/pat", patHandler.RegisterRoutes)
				protected.Post("/oauth/grant", oauthHandler.Grant)
				protected.Get("/files/{type}/{id}/{filename}", filesHandler.Serve)
				protected.With(platformmiddleware.RequireAnyPermission(
					"admin:roles:view",
					"admin:users:view",
					"admin:settings:view",
				)).Get("/modules", authHandler.ListModules)
				protected.Route("/notifications", notificationsHandler.RegisterRoutes)

				protected.Route("/admin", func(admin chi.Router) {
					admin.Use(platformmiddleware.RequireModuleAccess(rbac.ModuleAdmin))
					admin.Route("/audit-logs", auditLogsHandler.RegisterRoutes)
					admin.With(platformmiddleware.RequireAnyPermission(
						"admin:roles:view",
						"admin:users:view",
						"admin:settings:view",
					)).Get("/roles", authHandler.ListRoles)
					admin.With(platformmiddleware.RequireAnyPermission(
						"admin:roles:view",
						"admin:users:view",
					)).Get("/roles/{roleID}", authHandler.GetRole)
					admin.With(platformmiddleware.RequirePermission("admin:roles:manage")).Post("/roles", authHandler.CreateRole)
					admin.With(platformmiddleware.RequirePermission("admin:roles:manage")).Put("/roles/{roleID}", authHandler.UpdateRole)
					admin.With(platformmiddleware.RequirePermission("admin:roles:manage")).Delete("/roles/{roleID}", authHandler.DeleteRole)
					admin.With(platformmiddleware.RequirePermission("admin:roles:manage")).Patch("/roles/{roleID}/toggle", authHandler.ToggleRole)
					admin.With(platformmiddleware.RequirePermission("admin:roles:manage")).Post("/roles/{roleID}/duplicate", authHandler.DuplicateRole)
					admin.With(platformmiddleware.RequirePermission("admin:roles:view")).Get("/permissions", authHandler.ListPermissions)

					admin.With(platformmiddleware.RequirePermission("admin:users:view")).Get("/users", authHandler.ListUsers)
					admin.With(platformmiddleware.RequirePermission("admin:users:view")).Get("/users/{userID}", authHandler.GetUser)
					admin.With(platformmiddleware.RequirePermission("admin:users:manage")).Put("/users/{userID}/roles", authHandler.UpdateUserRoles)
					admin.With(platformmiddleware.RequirePermission("admin:users:manage")).Patch("/users/{userID}/active", authHandler.ToggleUserActive)
					admin.With(platformmiddleware.RequirePermission("admin:users:manage")).Post("/users/{userID}/ensure-employee-profile", authHandler.EnsureUserEmployeeProfile)
					admin.With(platformmiddleware.SuperAdminMiddleware()).Post("/users/{userID}/toggle-super-admin", authHandler.ToggleUserSuperAdmin)

					admin.With(platformmiddleware.RequirePermission("admin:settings:view")).Get("/settings", authHandler.GetSettings)
					admin.With(platformmiddleware.RequirePermission("admin:settings:view")).Get("/settings/departments", authHandler.ListSettingsDepartments)
					admin.With(platformmiddleware.RequirePermission("admin:settings:manage")).Put("/settings/default-roles", authHandler.UpdateDefaultRoles)
					admin.With(platformmiddleware.RequirePermission("admin:settings:manage")).Put("/settings/auto-create-employee", authHandler.UpdateAutoCreateEmployee)
					admin.With(platformmiddleware.RequirePermission("admin:settings:manage")).Put("/settings/mail-delivery", authHandler.UpdateMailDelivery)
					admin.With(platformmiddleware.RequirePermission("admin:settings:manage")).Put("/settings/reimbursement-reminder", authHandler.UpdateReimbursementReminder)
					admin.With(platformmiddleware.RequirePermission("admin:settings:manage")).Put("/settings/lead-follow-up", authHandler.UpdateLeadFollowUp)
					admin.With(platformmiddleware.RequirePermission("admin:settings:view")).Get("/settings/document-mail", authHandler.GetDocumentMail)
					admin.With(platformmiddleware.RequirePermission("admin:settings:manage")).Put("/settings/document-mail", authHandler.UpdateDocumentMail)
					admin.With(
						platformmiddleware.RequirePermission("admin:settings:manage"),
						platformmiddleware.NewUserRateLimit(5, time.Minute, "RATE_LIMITED", "Terlalu banyak email uji. Coba lagi sebentar."),
					).Post("/settings/document-mail/test", authHandler.SendDocumentMailTest)
					admin.With(platformmiddleware.RequirePermission("admin:settings:view")).Get("/settings/company-profile", authHandler.GetCompanyProfile)
					admin.With(platformmiddleware.RequirePermission("admin:settings:manage")).Put("/settings/company-profile", authHandler.UpdateCompanyProfile)
					admin.With(platformmiddleware.RequirePermission("admin:settings:view")).Get("/settings/company-profile/logo", authHandler.GetCompanyLogo)
					admin.With(
						platformmiddleware.RequirePermission("admin:settings:manage"),
						platformmiddleware.NewUserRateLimit(10, time.Minute, "RATE_LIMITED", "Terlalu banyak unggahan logo. Coba lagi sebentar."),
					).Post("/settings/company-profile/logo", authHandler.UploadCompanyLogo)
					admin.With(platformmiddleware.RequirePermission("admin:settings:manage")).Delete("/settings/company-profile/logo", authHandler.DeleteCompanyLogo)

					admin.With(platformmiddleware.SuperAdminMiddleware()).Get("/settings/registration", authHandler.GetRegistrationSettings)
					admin.With(platformmiddleware.SuperAdminMiddleware()).Put("/settings/registration", authHandler.UpdateRegistrationSettings)
					admin.With(platformmiddleware.SuperAdminMiddleware()).Post("/settings/registration/roll", authHandler.RollRegistrationCode)
				})

				protected.Route("/operational", func(module chi.Router) {
					module.Use(platformmiddleware.RequireModuleAccess(rbac.ModuleOperational))
					module.With(platformmiddleware.RequirePermission("operational:project:view")).Get("/overview", operationalOverviewHandler.Get)

					module.Route("/projects", projectsHandler.RegisterRoutes)
					module.With(projectsHandler.RequireProjectAccess).Route("/projects/{projectID}/columns", kanbanHandler.RegisterColumnRoutes)
					module.With(projectsHandler.RequireProjectAccess).Route("/projects/{projectID}/tasks", kanbanHandler.RegisterTaskRoutes)
					if a.projectContractsHandler != nil {
						module.With(projectsHandler.RequireProjectAccess).Group(a.projectContractsHandler.RegisterRoutes)
					}
					module.With(platformmiddleware.RequirePermission("operational:task:view")).Get("/tasks/mine", kanbanHandler.ListMyTasks)
					module.Route("/vps", vpsHandler.RegisterRoutes)
					module.Route("/domains", domainHandler.RegisterRoutes)
					if a.invoicesHandler != nil {
						module.Route("/client-invoices", a.invoicesHandler.RegisterRoutes)
					}
					if a.legalHandler != nil {
						module.Route("/legal-documents", a.legalHandler.RegisterDocumentRoutes)
						module.Route("/legal-parties", a.legalHandler.RegisterPartyRoutes)
					}
				})

				protected.Route("/discord-reminder", func(r chi.Router) {
					r.Use(platformmiddleware.RequireModuleAccess(rbac.ModuleOperational))
					discordReminderHandler.RegisterRoutes(r)
				})

				protected.Route("/tracker", func(tracker chi.Router) {
					tracker.Use(platformmiddleware.RequireModuleAccess(rbac.ModuleOperational))
					trackerHandler.RegisterRoutes(tracker)
					trackerReminderHandler.RegisterRoutes(tracker)
				})

				protected.Route("/hris", func(module chi.Router) {
					module.Use(platformmiddleware.RequireModuleAccess(rbac.ModuleHRIS))
					module.With(platformmiddleware.RequirePermission("hris:employee:view")).Get("/overview", hrisOverviewHandler.Get)
					compensationPolicyHandler.RegisterRoutes(module)

					module.Route("/employees", employeesHandler.RegisterRoutes)
					module.Route("/departments", departmentsHandler.RegisterRoutes)
					module.Route("/employees/{employeeID}/salaries", compensationHandler.RegisterSalaryRoutes)
					module.Route("/employees/{employeeID}/hr-profile", hrProfilesHandler.RegisterRoutes)
					module.Route("/payslips", payslipsHandler.RegisterRoutes)
					module.Route("/contracts", contractsHandler.RegisterRoutes)
					module.Route("/email-deliveries", emailDeliveriesHandler.RegisterRoutes)
					module.Route("/employees/{employeeID}/bonuses", compensationHandler.RegisterBonusRoutes)
					module.With(platformmiddleware.RequirePermission("hris:bonus:edit")).Put("/bonuses/{bonusID}", compensationHandler.UpdateBonus)
					module.With(platformmiddleware.RequirePermission("hris:bonus:delete")).Delete("/bonuses/{bonusID}", compensationHandler.DeleteBonus)
					module.With(platformmiddleware.RequirePermission("hris:bonus:approve")).Patch("/bonuses/{bonusID}/approve", compensationHandler.ApproveBonus)
					module.With(platformmiddleware.RequirePermission("hris:bonus:approve")).Patch("/bonuses/{bonusID}/reject", compensationHandler.RejectBonus)
					module.Route("/finance", financeHandler.RegisterRoutes)
					module.Route("/reimbursements", reimbursementsHandler.RegisterRoutes)
					if a.debtsHandler != nil {
						module.Route("/debts", a.debtsHandler.RegisterRoutes)
					}
					module.Route("/subscriptions", subscriptionsHandler.RegisterRoutes)
				})

				protected.Route("/marketing", func(module chi.Router) {
					module.Use(platformmiddleware.RequireModuleAccess(rbac.ModuleMarketing))
					module.With(platformmiddleware.RequirePermission("marketing:campaign:view")).Get("/overview", marketingOverviewHandler.Get)

					module.Route("/campaigns", campaignsHandler.RegisterRoutes)
					module.Route("/ads-metrics", adsMetricsHandler.RegisterRoutes)
					module.Route("/leads", leadsHandler.RegisterRoutes)
					module.Route("/columns", campaignsHandler.RegisterColumnRoutes)
				})

				protected.Route("/wa", func(wa chi.Router) {
					wa.Use(platformmiddleware.RequireModuleAccess(rbac.ModuleOperational))
					waHandler.RegisterRoutes(wa)
				})
			})
		})
	})

	// MCP endpoint. Tools are derived from the live route table (minus superadmin
	// + public routes) and dispatched in-process, so they re-enter the tenant +
	// auth + RBAC chain with the caller's personal access token.
	mcpTools, err := mcp.BuildCatalog(router)
	if err != nil {
		return nil, fmt.Errorf("build mcp catalog: %w", err)
	}
	mcpServer := mcp.NewServer(mcpTools, mcp.InProcessExecutor{Handler: func() http.Handler { return a.router }}, "", mcpServerVersion)
	mcpServer.SetAuthorizer(func(token string) bool {
		if backendauth.IsPersonalAccessToken(token) {
			return true
		}
		_, err := authService.ParseAccessToken(token)
		return err == nil
	})
	router.Handle("/mcp", mcpServer.HTTPHandler())

	return router, nil
}

func (a *App) startBackgroundJobs(authService *authservice.Service, subscriptionsService *hrisservice.SubscriptionsService, trackerService *operationalservice.TrackerService, trackerReminderService *operationalservice.TrackerReminderService, discordReminderService *operationalservice.DiscordReminderService, reimbursementsService *hrisservice.ReimbursementsService, whatsappService *waservice.Service, emailDeliveryService *notificationsservice.EmailDeliveryService, vpsMonitorService *operationalservice.VPSMonitorService, domainMonitorService *operationalservice.DomainMonitorService, documentWorker *hrisservice.DocumentWorker, documentMailer *hrisservice.DocumentMailer, leadsService *marketingservice.LeadsService, invoicesService *invoiceservice.Service) {
	ctx, cancel := context.WithCancel(context.Background())
	a.backgroundCancel = cancel

	// Permission cache otherwise leaks slowly via stale entries from users
	// who never come back (TTL only deletes on access).
	a.permissionCache.StartSweeper(ctx, 5*time.Minute)

	runPerTenant := func(name string, fn func(ctx context.Context, t tenant.Info) error) {
		if err := platformmiddleware.ForEachTenant(ctx, a.db, fn); err != nil {
			slog.ErrorContext(ctx, "per-tenant background job failed", "job", name, "error", err)
		}
	}

	runBackground := func(name string, fn func()) {
		go func() {
			defer func() {
				if r := recover(); r != nil {
					slog.ErrorContext(ctx, "background job panicked", "job", name, "panic", r, "stack", string(debug.Stack()))
				}
			}()
			fn()
		}()
	}

	// runOnTick calls tick on an interval, optionally once immediately at startup.
	runOnTick := func(name string, interval time.Duration, runImmediately bool, tick func(now time.Time)) {
		runBackground(name, func() {
			if runImmediately {
				tick(time.Now())
			}
			ticker := time.NewTicker(interval)
			defer ticker.Stop()
			for {
				select {
				case <-ctx.Done():
					return
				case tickAt := <-ticker.C:
					tick(tickAt)
				}
			}
		})
	}

	// runPerTenantTicker runs fn for every tenant on an interval, passing the
	// tick time as the job's "now".
	runPerTenantTicker := func(name string, interval time.Duration, runImmediately bool, fn func(ctx context.Context, t tenant.Info, now time.Time) error) {
		runOnTick(name, interval, runImmediately, func(now time.Time) {
			runPerTenant(name, func(tCtx context.Context, t tenant.Info) error {
				return fn(tCtx, t, now)
			})
		})
	}

	// runPerTenantCron calls fn once for every clock minute. A run that takes
	// longer than a minute (a throttled WhatsApp broadcast, for example) makes
	// the ticker drop ticks; the minutes missed meanwhile are caught up, so a
	// schedule that falls in them still fires.
	runPerTenantCron := func(name string, fn func(ctx context.Context, t tenant.Info, now time.Time) error) {
		var last time.Time
		runOnTick(name, time.Minute, true, func(time.Time) {
			for _, minute := range minutesSince(last, time.Now()) {
				runPerTenant(name, func(tCtx context.Context, t tenant.Info) error {
					return fn(tCtx, t, minute)
				})
				last = minute
			}
		})
	}

	// Existing audit_logs rows are only rewritten with the explicit
	// AUDIT_SCRUB_EXISTING opt-in (off by default).
	if job := auditScrubJob(ctx, a.cfg.DataMaintenance.AuditScrubExisting, a.db, a.auditRepository); job != nil {
		runBackground("audit_redaction_scrub", job)
	}

	runBackground("background_scheduler", func() {
		defer func() {
			if r := recover(); r != nil {
				slog.ErrorContext(ctx, "background job panicked", "job", "background_scheduler", "panic", r, "stack", string(debug.Stack()))
			}
		}()

		ticker := time.NewTicker(24 * time.Hour)
		defer ticker.Stop()

		runPerTenant("subscription_alerts", func(tCtx context.Context, t tenant.Info) error {
			return subscriptionsService.GenerateSubscriptionAlerts(tCtx, time.Now())
		})
		runPerTenant("tracker_retention", func(tCtx context.Context, t tenant.Info) error {
			_, err := trackerService.PurgeOldData(tCtx, time.Now())
			return err
		})
		runPerTenant("registration_auto_roll", func(tCtx context.Context, t tenant.Info) error {
			_, _, err := authService.AutoRollRegistrationCodeIfExpired(tCtx, time.Now())
			return err
		})
		runPerTenant("vps_rollup_yesterday", func(tCtx context.Context, t tenant.Info) error {
			return vpsMonitorService.RollupYesterday(tCtx, time.Now())
		})
		runPerTenant("vps_purge_events", func(tCtx context.Context, t tenant.Info) error {
			_, err := vpsMonitorService.PurgeOldEvents(tCtx, time.Now(), 7)
			return err
		})
		runPerTenant("vps_renewal_alerts", func(tCtx context.Context, t tenant.Info) error {
			return vpsMonitorService.SendRenewalAlerts(tCtx, time.Now(), 7)
		})
		runPerTenant("domain_renewal_alerts", func(tCtx context.Context, t tenant.Info) error {
			return domainMonitorService.SendRenewalAlerts(tCtx, time.Now(), 30)
		})
		runPerTenant("domain_purge_events", func(tCtx context.Context, t tenant.Info) error {
			_, err := domainMonitorService.PurgeOldEvents(tCtx, time.Now(), 7)
			return err
		})
		runPerTenant("domain_whois_sync", func(tCtx context.Context, t tenant.Info) error {
			return domainMonitorService.SyncWhoisAll(tCtx, time.Now())
		})

		for {
			select {
			case <-ctx.Done():
				return
			case tickAt := <-ticker.C:
				runPerTenant("subscription_alerts", func(tCtx context.Context, t tenant.Info) error {
					return subscriptionsService.GenerateSubscriptionAlerts(tCtx, tickAt)
				})
				runPerTenant("tracker_retention", func(tCtx context.Context, t tenant.Info) error {
					_, err := trackerService.PurgeOldData(tCtx, tickAt)
					return err
				})
				runPerTenant("registration_auto_roll", func(tCtx context.Context, t tenant.Info) error {
					_, _, err := authService.AutoRollRegistrationCodeIfExpired(tCtx, tickAt)
					return err
				})
				runPerTenant("vps_rollup_yesterday", func(tCtx context.Context, t tenant.Info) error {
					return vpsMonitorService.RollupYesterday(tCtx, tickAt)
				})
				runPerTenant("vps_purge_events", func(tCtx context.Context, t tenant.Info) error {
					_, err := vpsMonitorService.PurgeOldEvents(tCtx, tickAt, 7)
					return err
				})
				runPerTenant("vps_renewal_alerts", func(tCtx context.Context, t tenant.Info) error {
					return vpsMonitorService.SendRenewalAlerts(tCtx, tickAt, 7)
				})
				runPerTenant("domain_renewal_alerts", func(tCtx context.Context, t tenant.Info) error {
					return domainMonitorService.SendRenewalAlerts(tCtx, tickAt, 30)
				})
				runPerTenant("domain_purge_events", func(tCtx context.Context, t tenant.Info) error {
					_, err := domainMonitorService.PurgeOldEvents(tCtx, tickAt, 7)
					return err
				})
				runPerTenant("domain_whois_sync", func(tCtx context.Context, t tenant.Info) error {
					return domainMonitorService.SyncWhoisAll(tCtx, tickAt)
				})
			}
		}
	})

	// DNS check interval is per-domain (default 1h); 5 min tick is fine because
	// RunDueDNSChecks filters by what's due.
	runPerTenantTicker("domain_dns_run_due", 5*time.Minute, false, func(tCtx context.Context, t tenant.Info, now time.Time) error {
		return domainMonitorService.RunDueDNSChecks(tCtx, now)
	})

	// 30s tick — the smallest configurable VPS check interval; RunDueChecks
	// filters so the loop is cheap when nothing is due.
	runPerTenantTicker("vps_monitor_run_due", 30*time.Second, false, func(tCtx context.Context, t tenant.Info, now time.Time) error {
		return vpsMonitorService.RunDueChecks(tCtx, now)
	})

	runPerTenantCron("wa_scheduler", func(tCtx context.Context, t tenant.Info, now time.Time) error {
		return whatsappService.RunCronJobs(tCtx, now)
	})

	runPerTenantCron("email_scheduler", func(tCtx context.Context, t tenant.Info, now time.Time) error {
		return emailDeliveryService.RunCronJobs(tCtx, now)
	})

	runPerTenantCron("reimbursement_reminder_scheduler", func(tCtx context.Context, t tenant.Info, now time.Time) error {
		return reimbursementsService.RunReminderJobs(tCtx, now)
	})

	runPerTenantTicker("lead_follow_up_reminder", 5*time.Minute, false, func(tCtx context.Context, t tenant.Info, now time.Time) error {
		return leadsService.RunFollowUpReminder(tCtx, now)
	})

	runPerTenantTicker("client_invoice_reminder", 5*time.Minute, false, func(tCtx context.Context, t tenant.Info, now time.Time) error {
		return invoicesService.RunReminder(tCtx, now)
	})

	runPerTenantTicker("tracker_reminder_scheduler", time.Minute, false, func(tCtx context.Context, t tenant.Info, now time.Time) error {
		return trackerReminderService.RunReminderJobs(tCtx, now)
	})

	runPerTenantTicker("discord_reminder_scheduler", time.Minute, false, func(tCtx context.Context, t tenant.Info, now time.Time) error {
		return discordReminderService.RunReminderJobs(tCtx, now)
	})

	// Document worker: renders queued payslips/contracts to PDF. The sweep
	// (at startup, then every minute) re-queues rows left 'pending' or stuck
	// in 'rendering'; generation enqueues directly.
	runBackground("document_worker", func() {
		documentWorker.Run(ctx)
	})
	runPerTenantTicker("document_render_sweep", time.Minute, true, func(tCtx context.Context, t tenant.Info, now time.Time) error {
		return documentWorker.Sweep(tCtx, t, now)
	})
	// Document e-mail batches run in memory: queued/sending rows left by a
	// process that stopped are failed after the stale window, so the slips
	// can be sent again ('Kirim ulang') instead of staying 'Antre kirim'.
	runPerTenantTicker("document_delivery_stale_sweep", time.Minute, true, func(tCtx context.Context, t tenant.Info, now time.Time) error {
		return documentMailer.SweepStale(tCtx)
	})

	// Close sessions orphaned by crashed/disconnected extensions so a later
	// heartbeat cannot resurrect a stale session and back-fill the offline gap.
	runPerTenantTicker("tracker_stale_sessions", 5*time.Minute, false, func(tCtx context.Context, t tenant.Info, now time.Time) error {
		_, err := trackerService.EndStaleSessions(tCtx, now)
		return err
	})
}

// documentMailCaptureAddr resolves where document email goes. Only an
// explicit APP_ENV=development captures it (Mailpit at localhost:1025 unless
// DOCUMENT_MAIL_DEV_SMTP_ADDR says otherwise); anywhere else it always goes
// to the constant smtp.gmail.com.
func documentMailCaptureAddr(ctx context.Context, cfg config.Config) string {
	capture := cfg.DocumentMailCapture()
	switch capture.Source {
	case config.MailCaptureEnvInvalid:
		slog.WarnContext(ctx, "DOCUMENT_MAIL_DEV_SMTP_ADDR is invalid; falling back to the default development capture server (set it to off to send through Gmail)", "reason", capture.Warning, "addr", capture.Addr)
	case config.MailCaptureNotDevelopment:
		if capture.Warning != "" {
			slog.WarnContext(ctx, "DOCUMENT_MAIL_DEV_SMTP_ADDR ignored; document email uses smtp.gmail.com", "reason", capture.Warning, "app_env", cfg.RawAppEnv)
		}
	case config.MailCaptureOff:
		slog.InfoContext(ctx, "document mail dev capture switched off (DOCUMENT_MAIL_DEV_SMTP_ADDR=off): document email goes to smtp.gmail.com even in development")
	}
	if capture.Addr != "" {
		slog.WarnContext(ctx, "document mail dev capture active: document email is sent with plain SMTP (no TLS, no auth) to the local capture server instead of smtp.gmail.com", "addr", capture.Addr, "source", capture.Source)
	}
	return capture.Addr
}

// logDocumentEngine writes one startup line on how PDF conversion was
// resolved (the soffice path is fine in server logs; it never reaches the
// API).
func logDocumentEngine(ctx context.Context, documents config.DocumentsConfig) {
	switch documents.SofficeSource {
	case config.SofficeSourceAuto, config.SofficeSourceEnv:
		slog.InfoContext(ctx, "document PDF conversion enabled", "soffice_source", documents.SofficeSource, "soffice", documents.SofficeBin, "lo_profile_dir", documents.LOProfileDir, "lo_profile_default", documents.LOProfileDirDefaulted)
	case config.SofficeSourceDisabled:
		slog.InfoContext(ctx, "document PDF conversion disabled by SOFFICE_BIN; documents are DOCX only and sending is refused unless DOCUMENTS_ALLOW_DOCX_SEND=true", "soffice_source", documents.SofficeSource)
	case config.SofficeSourceEnvInvalid:
		slog.WarnContext(ctx, "SOFFICE_BIN is not an executable file; PDF conversion disabled (unset it to auto-detect LibreOffice, or set it to off)", "soffice_source", documents.SofficeSource, "soffice_bin", documents.SofficeRequested, "reason", documents.SofficeInvalidReason)
	default:
		slog.InfoContext(ctx, "LibreOffice not found: documents are DOCX only and sending is refused unless DOCUMENTS_ALLOW_DOCX_SEND=true. Install LibreOffice (macOS: brew install --cask libreoffice; Debian/Ubuntu: apt install libreoffice-writer) and restart, or set SOFFICE_BIN", "soffice_source", documents.SofficeSource)
	}
}

func runMigrations(databaseURL string) error {
	migrationsPath, err := resolveMigrationsPath()
	if err != nil {
		return err
	}

	sqlDB, err := sql.Open("pgx", databaseURL)
	if err != nil {
		return fmt.Errorf("open database for migrations: %w", err)
	}
	defer sqlDB.Close()

	driver, err := postgres.WithInstance(sqlDB, &postgres.Config{})
	if err != nil {
		return fmt.Errorf("create migration driver: %w", err)
	}

	instance, err := migrate.NewWithDatabaseInstance(
		"file://"+filepath.ToSlash(migrationsPath),
		"postgres",
		driver,
	)
	if err != nil {
		return fmt.Errorf("create migration instance: %w", err)
	}
	defer instance.Close()

	if err := instance.Up(); err != nil && !errors.Is(err, migrate.ErrNoChange) {
		return fmt.Errorf("apply migrations: %w", err)
	}

	return nil
}

func resolveMigrationsPath() (string, error) {
	candidates := []string{
		"migrations",
		filepath.Join("backend", "migrations"),
		filepath.Join("..", "migrations"),
		filepath.Join("..", "..", "backend", "migrations"),
	}

	for _, candidate := range candidates {
		if info, err := os.Stat(candidate); err == nil && info.IsDir() {
			absolutePath, absErr := filepath.Abs(candidate)
			if absErr != nil {
				return "", fmt.Errorf("resolve migrations path: %w", absErr)
			}

			return absolutePath, nil
		}
	}

	return "", errors.New("migrations directory not found")
}

func ensureRuntimeDirectories(cfg config.Config) error {
	if err := os.MkdirAll(cfg.UploadsDir, 0o755); err != nil {
		return fmt.Errorf("create uploads dir: %w", err)
	}

	// The LibreOffice profile is reused across conversions. A failure here is
	// not fatal: the converter reports it per job and documents stay DOCX.
	if cfg.Documents.PDFEnabled() && cfg.Documents.LOProfileDir != "" {
		if err := os.MkdirAll(cfg.Documents.LOProfileDir, 0o700); err != nil {
			slog.Warn("cannot create DOCUMENT_LO_PROFILE_DIR; PDF conversion may fail", "dir", cfg.Documents.LOProfileDir, "error", err)
		} else if err := docgen.SecureProfileDir(cfg.Documents.LOProfileDir); err != nil {
			slog.Warn("LibreOffice profile dir rejected; PDF conversion uses a throwaway profile per job (slower)", "dir", cfg.Documents.LOProfileDir, "reason", err.Error())
		}
	}

	return nil
}

const defaultTenantID = "00000000-0000-0000-0000-000000000001"

const mcpServerVersion = "0.1.0"

// publicAPIPrefix holds the unauthenticated routes called from tenant websites.
const publicAPIPrefix = "/api/v1/public/"

// seedTenants ensures every tenant defined in the TENANTS env var exists in the
// database with the correct name, slug, domains, and a WA config row.
// The first tenant reuses the well-known UUID created by the migration
// (existing data is backfilled to it). Additional tenants are upserted by slug.
// Runs as superuser — no RLS.
func seedTenants(ctx context.Context, pool *pgxpool.Pool, tenants []config.TenantConfig, waDefaults config.WAHADefaultsConfig) error {
	for i, tc := range tenants {
		var tenantID string

		if i == 0 {
			// First tenant: update the migration placeholder.
			tenantID = defaultTenantID
			// Only when TENANTS changed it: a plain restart leaves the row
			// (and its updated_at) untouched.
			_, err := pool.Exec(ctx,
				`UPDATE tenants SET name = $1, slug = $2, updated_at = NOW()
				 WHERE id = $3
				   AND (name IS DISTINCT FROM $1 OR slug IS DISTINCT FROM $2)`,
				tc.Name, tc.Slug, tenantID)
			if err != nil {
				return fmt.Errorf("update default tenant: %w", err)
			}
		} else {
			// Additional tenants: insert or update by slug.
			err := pool.QueryRow(ctx,
				`INSERT INTO tenants (name, slug)
				 VALUES ($1, $2)
				 ON CONFLICT (slug) DO UPDATE SET
				   name = EXCLUDED.name,
				   updated_at = CASE WHEN tenants.name IS DISTINCT FROM EXCLUDED.name THEN NOW() ELSE tenants.updated_at END
				 RETURNING id::text`,
				tc.Name, tc.Slug).Scan(&tenantID)
			if err != nil {
				return fmt.Errorf("upsert tenant %q: %w", tc.Slug, err)
			}
		}

		// Upsert domains (first = primary).
		for j, domain := range tc.Domains {
			domain = strings.TrimSpace(domain)
			if domain == "" {
				continue
			}
			_, err := pool.Exec(ctx,
				`INSERT INTO tenant_domains (tenant_id, domain, is_primary)
				 VALUES ($1, $2, $3)
				 ON CONFLICT (domain) DO UPDATE
				   SET is_primary = EXCLUDED.is_primary,
				       tenant_id  = EXCLUDED.tenant_id
				 WHERE (tenant_domains.is_primary, tenant_domains.tenant_id)
				   IS DISTINCT FROM (EXCLUDED.is_primary, EXCLUDED.tenant_id)`,
				tenantID, domain, j == 0)
			if err != nil {
				return fmt.Errorf("upsert domain %q for tenant %q: %w", domain, tc.Slug, err)
			}
		}

		// Ensure WA config row exists (disabled by default, admin enables via UI).
		// tenant_wa_configs has RLS, so we must SET the GUC on a dedicated connection.
		waConn, err := pool.Acquire(ctx)
		if err != nil {
			return fmt.Errorf("acquire conn for wa config seed: %w", err)
		}
		_, err = waConn.Exec(ctx, fmt.Sprintf("SET app.current_tenant = '%s'", tenantID))
		if err != nil {
			waConn.Release()
			return fmt.Errorf("set tenant guc for wa config seed: %w", err)
		}
		_, err = waConn.Exec(ctx,
			`INSERT INTO tenant_wa_configs (
				tenant_id, api_url, api_key, session_name, enabled,
				max_daily_messages, min_delay_ms, max_delay_ms,
				reminder_cron, weekly_digest_cron
			 )
			 VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10)
			 ON CONFLICT (tenant_id) DO NOTHING`,
			tenantID,
			waDefaults.APIURL, waDefaults.APIKey, waDefaults.SessionName, waDefaults.Enabled,
			waDefaults.MaxDailyMessages, waDefaults.MinDelayMS, waDefaults.MaxDelayMS,
			waDefaults.ReminderCron, waDefaults.WeeklyDigestCron,
		)
		_, _ = waConn.Exec(ctx, "RESET ALL")
		waConn.Release()
		if err != nil {
			return fmt.Errorf("seed wa config for tenant %q: %w", tc.Slug, err)
		}

		// Ensure tracker_reminder_configs row exists (enabled by default, admin tunes via UI).
		trConn, err := pool.Acquire(ctx)
		if err != nil {
			return fmt.Errorf("acquire conn for tracker reminder config seed: %w", err)
		}
		_, err = trConn.Exec(ctx, fmt.Sprintf("SET app.current_tenant = '%s'", tenantID))
		if err != nil {
			trConn.Release()
			return fmt.Errorf("set tenant guc for tracker reminder config seed: %w", err)
		}
		_, err = trConn.Exec(ctx,
			`INSERT INTO tracker_reminder_configs (tenant_id)
			 VALUES ($1::uuid)
			 ON CONFLICT (tenant_id) DO NOTHING`,
			tenantID)
		_, _ = trConn.Exec(ctx, "RESET ALL")
		trConn.Release()
		if err != nil {
			return fmt.Errorf("seed tracker reminder config for tenant %q: %w", tc.Slug, err)
		}

		// Ensure discord_reminder_configs row exists (disabled by default;
		// webhook URL + shared secret set via super-admin API, not env).
		drConn, err := pool.Acquire(ctx)
		if err != nil {
			return fmt.Errorf("acquire conn for discord reminder config seed: %w", err)
		}
		_, err = drConn.Exec(ctx, fmt.Sprintf("SET app.current_tenant = '%s'", tenantID))
		if err != nil {
			drConn.Release()
			return fmt.Errorf("set tenant guc for discord reminder config seed: %w", err)
		}
		_, err = drConn.Exec(ctx,
			`INSERT INTO discord_reminder_configs (tenant_id)
			 VALUES ($1::uuid)
			 ON CONFLICT (tenant_id) DO NOTHING`,
			tenantID)
		_, _ = drConn.Exec(ctx, "RESET ALL")
		drConn.Release()
		if err != nil {
			return fmt.Errorf("seed discord reminder config for tenant %q: %w", tc.Slug, err)
		}

		// Ensure compensation_policies row exists (defaults seeded, admin tunes via UI).
		cpConn, err := pool.Acquire(ctx)
		if err != nil {
			return fmt.Errorf("acquire conn for compensation policy seed: %w", err)
		}
		_, err = cpConn.Exec(ctx, fmt.Sprintf("SET app.current_tenant = '%s'", tenantID))
		if err != nil {
			cpConn.Release()
			return fmt.Errorf("set tenant guc for compensation policy seed: %w", err)
		}
		_, err = cpConn.Exec(ctx,
			`INSERT INTO compensation_policies (tenant_id)
			 VALUES ($1::uuid)
			 ON CONFLICT (tenant_id) DO NOTHING`,
			tenantID)
		_, _ = cpConn.Exec(ctx, "RESET ALL")
		cpConn.Release()
		if err != nil {
			return fmt.Errorf("seed compensation policy for tenant %q: %w", tc.Slug, err)
		}

		slog.InfoContext(ctx, "tenant seeded", "name", tc.Name, "slug", tc.Slug, "domains", tc.Domains)
	}
	return nil
}
