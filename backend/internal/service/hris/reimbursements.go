package hris

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"path/filepath"
	"strings"
	"sync"
	"time"

	shareddto "github.com/kana-consultant/kantor/backend/internal/dto"
	hrisdto "github.com/kana-consultant/kantor/backend/internal/dto/hris"
	platformmiddleware "github.com/kana-consultant/kantor/backend/internal/middleware"
	"github.com/kana-consultant/kantor/backend/internal/model"
	"github.com/kana-consultant/kantor/backend/internal/rbac"
	"github.com/kana-consultant/kantor/backend/internal/repository"
	hrisrepo "github.com/kana-consultant/kantor/backend/internal/repository/hris"
	notificationsrepo "github.com/kana-consultant/kantor/backend/internal/repository/notifications"
)

var (
	ErrReimbursementNotFound          = errors.New("reimbursement not found")
	ErrReimbursementForbidden         = errors.New("reimbursement access is forbidden")
	ErrReimbursementInvalidState      = errors.New("reimbursement status transition is invalid")
	ErrReimbursementInvalidAttachment = errors.New("reimbursement attachment is invalid")
	ErrReimbursementAttachmentLimit   = errors.New("reimbursement can only keep up to 5 attachments")
)

const maxReimbursementAttachments = 5

// ReimbursementStatusNotifier is called when a reimbursement status changes.
type ReimbursementStatusNotifier interface {
	SendReimbursementStatusNotification(ctx context.Context, reimbursementID string, newStatus string, reviewerNotes string)
}

type reimbursementsRepository interface {
	Create(ctx context.Context, params hrisrepo.CreateReimbursementParams) (model.Reimbursement, error)
	List(ctx context.Context, params hrisrepo.ListReimbursementsParams) ([]model.Reimbursement, int64, error)
	GetByID(ctx context.Context, reimbursementID string) (model.Reimbursement, error)
	Update(ctx context.Context, reimbursementID string, params hrisrepo.UpdateReimbursementParams) (model.Reimbursement, error)
	Delete(ctx context.Context, reimbursementID string) error
	AddAttachments(ctx context.Context, reimbursementID string, attachments []string) (model.Reimbursement, error)
	ApplyManagerReview(ctx context.Context, reimbursementID string, params hrisrepo.ReviewReimbursementParams) (model.Reimbursement, error)
	BulkApplyManagerReview(ctx context.Context, ids []string, params hrisrepo.ReviewReimbursementParams) ([]model.Reimbursement, error)
	MarkPaid(ctx context.Context, reimbursementID string, actorID string, notes *string) (model.Reimbursement, error)
	BulkMarkPaid(ctx context.Context, ids []string, actorID string, notes *string) ([]model.Reimbursement, error)
	Summary(ctx context.Context, month int, year int, employeeID string, department string) (model.ReimbursementSummary, error)
	GetReminderDigest(ctx context.Context, status string, limit int) (model.ReimbursementReminderDigest, error)
}

type reimbursementsEmployeesRepository interface {
	GetEmployeeByID(ctx context.Context, employeeID string) (model.Employee, error)
	GetEmployeeByUserID(ctx context.Context, userID string) (model.Employee, error)
}

type reimbursementsAuthRepository interface {
	ListUserIDsByPermission(ctx context.Context, permissionID string) ([]string, error)
	ListUserReminderRecipients(ctx context.Context, userIDs []string) ([]model.ReimbursementReminderRecipient, error)
	GetReimbursementReminderSetting(ctx context.Context) (model.ReimbursementReminderSetting, error)
}

type reimbursementsNotificationsService interface {
	CreateMany(ctx context.Context, params []notificationsrepo.CreateParams) error
}

type ReimbursementReminderSender interface {
	SendReimbursementReminder(ctx context.Context, recipient model.ReimbursementReminderRecipient, digest model.ReimbursementReminderDigest)
}

type ReimbursementsService struct {
	repo                 reimbursementsRepository
	employeesRepo        reimbursementsEmployeesRepository
	authRepo             reimbursementsAuthRepository
	notificationsService reimbursementsNotificationsService
	statusNotifiers      []ReimbursementStatusNotifier
	reminderEmailSender  ReimbursementReminderSender
	reminderWASender     ReimbursementReminderSender
	financeService       *FinanceService
	reminderMu           sync.Mutex
	lastReminderRuns     map[string]time.Time
}

func NewReimbursementsService(
	repo reimbursementsRepository,
	employeesRepo reimbursementsEmployeesRepository,
	authRepo reimbursementsAuthRepository,
	notificationsService reimbursementsNotificationsService,
	financeService *FinanceService,
) *ReimbursementsService {
	return &ReimbursementsService{
		repo:                 repo,
		employeesRepo:        employeesRepo,
		authRepo:             authRepo,
		notificationsService: notificationsService,
		financeService:       financeService,
		lastReminderRuns:     make(map[string]time.Time),
	}
}

func (s *ReimbursementsService) SetWANotifier(n ReimbursementStatusNotifier) {
	if n != nil {
		s.statusNotifiers = append(s.statusNotifiers, n)
	}
}

func (s *ReimbursementsService) SetReminderEmailSender(sender ReimbursementReminderSender) {
	s.reminderEmailSender = sender
}

func (s *ReimbursementsService) SetReminderWASender(sender ReimbursementReminderSender) {
	s.reminderWASender = sender
}

func (s *ReimbursementsService) Create(ctx context.Context, request hrisdto.CreateReimbursementRequest, actorID string, perms *rbac.CachedPermissions) (model.Reimbursement, error) {
	transactionDate, err := shareddto.ParseDateOnly(request.TransactionDate)
	if err != nil {
		return model.Reimbursement{}, err
	}
	employee, err := s.employeesRepo.GetEmployeeByID(ctx, request.EmployeeID)
	if err != nil {
		return model.Reimbursement{}, mapReimbursementError(err)
	}

	if !canViewAllReimbursements(perms) {
		if employee.UserID == nil || strings.TrimSpace(*employee.UserID) != actorID {
			return model.Reimbursement{}, ErrReimbursementForbidden
		}
	}

	item, err := s.repo.Create(ctx, hrisrepo.CreateReimbursementParams{
		EmployeeID:      request.EmployeeID,
		Title:           strings.TrimSpace(request.Title),
		Category:        strings.TrimSpace(request.Category),
		Amount:          request.Amount,
		TransactionDate: transactionDate,
		Description:     strings.TrimSpace(request.Description),
		SubmittedBy:     actorID,
	})
	if err != nil {
		return model.Reimbursement{}, mapReimbursementError(err)
	}

	// The reimbursement is saved: a failed notification must not look like a
	// failed submission, or the employee submits it again.
	if err := s.notifyApproversForSubmission(ctx, item); err != nil {
		slog.ErrorContext(ctx, "failed to notify approvers of a reimbursement", "reimbursement_id", item.ID, "error", err)
	}

	return item, nil
}

func (s *ReimbursementsService) List(ctx context.Context, query hrisdto.ListReimbursementsQuery, actorID string, perms *rbac.CachedPermissions) ([]model.Reimbursement, int64, int, int, error) {
	page := query.Page
	if page < 1 {
		page = 1
	}
	perPage := query.PerPage
	if perPage < 1 {
		perPage = 20
	}

	employeeID := strings.TrimSpace(query.EmployeeID)
	if !canViewAllReimbursements(perms) {
		employee, err := s.employeesRepo.GetEmployeeByUserID(ctx, actorID)
		if err != nil {
			return nil, 0, page, perPage, mapReimbursementError(err)
		}
		// Non-admin users can only see their own reimbursements.
		// If a specific employee filter was requested but it's not their own, return forbidden.
		if employeeID != "" && employeeID != employee.ID {
			return nil, 0, page, perPage, ErrReimbursementForbidden
		}
		employeeID = employee.ID
	}

	items, total, err := s.repo.List(ctx, hrisrepo.ListReimbursementsParams{
		Page:       page,
		PerPage:    perPage,
		Status:     strings.TrimSpace(query.Status),
		EmployeeID: employeeID,
		Department: "",
		Month:      query.Month,
		Year:       query.Year,
		SortBy:     strings.TrimSpace(query.SortBy),
		SortOrder:  strings.TrimSpace(query.SortOrder),
	})
	return items, total, page, perPage, err
}

func (s *ReimbursementsService) Get(ctx context.Context, reimbursementID string, actorID string, perms *rbac.CachedPermissions) (model.Reimbursement, error) {
	item, err := s.repo.GetByID(ctx, reimbursementID)
	if err != nil {
		return model.Reimbursement{}, mapReimbursementError(err)
	}
	if err := s.ensureAccessible(ctx, item, actorID, perms); err != nil {
		return model.Reimbursement{}, err
	}
	return item, nil
}

func (s *ReimbursementsService) Update(ctx context.Context, reimbursementID string, request hrisdto.UpdateReimbursementRequest, actorID string, perms *rbac.CachedPermissions) (model.Reimbursement, []string, error) {
	transactionDate, err := shareddto.ParseDateOnly(request.TransactionDate)
	if err != nil {
		return model.Reimbursement{}, nil, err
	}
	item, err := s.repo.GetByID(ctx, reimbursementID)
	if err != nil {
		return model.Reimbursement{}, nil, mapReimbursementError(err)
	}
	if err := s.ensureEditable(ctx, item, actorID, perms); err != nil {
		return model.Reimbursement{}, nil, err
	}
	if item.Status != "submitted" {
		return model.Reimbursement{}, nil, ErrReimbursementInvalidState
	}
	keptAttachments := item.Attachments
	if request.KeptAttachments != nil {
		keptAttachments, err = filterKeptAttachments(item.Attachments, request.KeptAttachments)
		if err != nil {
			return model.Reimbursement{}, nil, err
		}
	}
	if len(keptAttachments) > maxReimbursementAttachments {
		return model.Reimbursement{}, nil, ErrReimbursementAttachmentLimit
	}
	removedAttachments := diffAttachmentPaths(item.Attachments, keptAttachments)
	updated, err := s.repo.Update(ctx, reimbursementID, hrisrepo.UpdateReimbursementParams{
		Title:           strings.TrimSpace(request.Title),
		Category:        strings.TrimSpace(request.Category),
		Amount:          request.Amount,
		TransactionDate: transactionDate,
		Description:     strings.TrimSpace(request.Description),
		Attachments:     keptAttachments,
	})
	if errors.Is(err, hrisrepo.ErrReimbursementNotFound) {
		// It existed above, so it was reviewed or deleted in the meantime.
		return model.Reimbursement{}, nil, ErrReimbursementInvalidState
	}
	if err != nil {
		return model.Reimbursement{}, nil, mapReimbursementError(err)
	}
	return updated, removedAttachments, nil
}

func (s *ReimbursementsService) Delete(ctx context.Context, reimbursementID string, actorID string, perms *rbac.CachedPermissions) ([]string, error) {
	item, err := s.repo.GetByID(ctx, reimbursementID)
	if err != nil {
		return nil, mapReimbursementError(err)
	}
	if err := s.ensureEditable(ctx, item, actorID, perms); err != nil {
		return nil, err
	}
	if item.Status != "submitted" {
		return nil, ErrReimbursementInvalidState
	}
	err = s.repo.Delete(ctx, reimbursementID)
	if errors.Is(err, hrisrepo.ErrReimbursementNotFound) {
		return nil, ErrReimbursementInvalidState
	}
	if err != nil {
		return nil, err
	}
	return item.Attachments, nil
}

func (s *ReimbursementsService) AddAttachments(ctx context.Context, reimbursementID string, attachments []string, actorID string, perms *rbac.CachedPermissions) (model.Reimbursement, error) {
	item, err := s.repo.GetByID(ctx, reimbursementID)
	if err != nil {
		return model.Reimbursement{}, mapReimbursementError(err)
	}
	if err := s.ensureEditable(ctx, item, actorID, perms); err != nil {
		return model.Reimbursement{}, err
	}
	if len(item.Attachments)+len(attachments) > maxReimbursementAttachments {
		return model.Reimbursement{}, ErrReimbursementAttachmentLimit
	}
	updated, err := s.repo.AddAttachments(ctx, reimbursementID, attachments)
	return updated, mapReimbursementError(err)
}

func (s *ReimbursementsService) ManagerReview(ctx context.Context, reimbursementID string, request hrisdto.ReviewReimbursementRequest, actorID string, perms *rbac.CachedPermissions) (model.Reimbursement, error) {
	if !canApproveReimbursements(perms) {
		return model.Reimbursement{}, ErrReimbursementForbidden
	}
	updated, err := s.repo.ApplyManagerReview(ctx, reimbursementID, hrisrepo.ReviewReimbursementParams{
		Decision: strings.TrimSpace(request.Decision),
		ActorID:  actorID,
		Notes:    request.Notes,
	})
	if err != nil {
		return model.Reimbursement{}, mapReimbursementError(err)
	}
	if err := s.notifyRequester(ctx, updated, "reimbursement.reviewed", "Reimbursement review updated"); err != nil {
		slog.ErrorContext(ctx, "failed to notify requester of a reimbursement review", "reimbursement_id", updated.ID, "error", err)
	}

	// UC-6: WA notification
	notes := ""
	if request.Notes != nil {
		notes = *request.Notes
	}
	s.dispatchStatusNotification(ctx, reimbursementID, updated.Status, notes)

	return updated, nil
}

func (s *ReimbursementsService) FinanceReview(ctx context.Context, reimbursementID string, request hrisdto.ReviewReimbursementRequest, actorID string, perms *rbac.CachedPermissions) (model.Reimbursement, error) {
	return s.ManagerReview(ctx, reimbursementID, request, actorID, perms)
}

func (s *ReimbursementsService) MarkPaid(ctx context.Context, reimbursementID string, notes *string, actorID string, perms *rbac.CachedPermissions) (model.Reimbursement, error) {
	if !canMarkPaidReimbursements(perms) {
		return model.Reimbursement{}, ErrReimbursementForbidden
	}

	// Use a transaction so MarkPaid + finance record are atomic.
	db := repository.DB(ctx, nil)
	if db == nil {
		return model.Reimbursement{}, fmt.Errorf("no database connection in context")
	}
	tx, err := db.Begin(ctx)
	if err != nil {
		return model.Reimbursement{}, fmt.Errorf("begin transaction: %w", err)
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	txCtx := repository.WithConn(ctx, tx)

	updated, err := s.repo.MarkPaid(txCtx, reimbursementID, actorID, notes)
	if err != nil {
		return model.Reimbursement{}, mapReimbursementError(err)
	}

	if s.financeService != nil {
		recordDate := time.Now()
		if updated.PaidAt != nil {
			recordDate = *updated.PaidAt
		}
		if finErr := s.financeService.RecordOutcome(txCtx, "reimbursement", updated.Amount, "Reimbursement: "+updated.Title, recordDate, actorID); finErr != nil {
			return model.Reimbursement{}, fmt.Errorf("record finance entry: %w", finErr)
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return model.Reimbursement{}, fmt.Errorf("commit transaction: %w", err)
	}

	if err := s.notifyRequester(ctx, updated, "reimbursement.paid", "Reimbursement has been marked as paid"); err != nil {
		slog.ErrorContext(ctx, "failed to notify requester of a reimbursement payment", "reimbursement_id", updated.ID, "error", err)
	}

	// UC-6: WA notification
	n := ""
	if notes != nil {
		n = *notes
	}
	s.dispatchStatusNotification(ctx, reimbursementID, updated.Status, n)

	return updated, nil
}

func (s *ReimbursementsService) BulkReview(ctx context.Context, request hrisdto.BulkReviewRequest, actorID string, perms *rbac.CachedPermissions) (int, error) {
	if !canApproveReimbursements(perms) {
		return 0, ErrReimbursementForbidden
	}
	updated, err := s.repo.BulkApplyManagerReview(ctx, request.IDs, hrisrepo.ReviewReimbursementParams{
		Decision: strings.TrimSpace(request.Decision),
		ActorID:  actorID,
		Notes:    request.Notes,
	})
	if err != nil {
		return 0, err
	}
	for _, item := range updated {
		_ = s.notifyRequester(ctx, item, "reimbursement.reviewed", "Reimbursement review updated")
		note := ""
		if request.Notes != nil {
			note = *request.Notes
		}
		s.dispatchStatusNotification(ctx, item.ID, item.Status, note)
	}
	return len(updated), nil
}

func (s *ReimbursementsService) BulkMarkPaid(ctx context.Context, request hrisdto.BulkMarkPaidRequest, actorID string, perms *rbac.CachedPermissions) (int, error) {
	if !canMarkPaidReimbursements(perms) {
		return 0, ErrReimbursementForbidden
	}

	db := repository.DB(ctx, nil)
	if db == nil {
		return 0, fmt.Errorf("no database connection in context")
	}
	tx, err := db.Begin(ctx)
	if err != nil {
		return 0, fmt.Errorf("begin transaction: %w", err)
	}
	defer tx.Rollback(ctx) //nolint:errcheck
	txCtx := repository.WithConn(ctx, tx)

	updated, err := s.repo.BulkMarkPaid(txCtx, request.IDs, actorID, request.Notes)
	if err != nil {
		return 0, err
	}

	if s.financeService != nil {
		for _, item := range updated {
			recordDate := time.Now()
			if item.PaidAt != nil {
				recordDate = *item.PaidAt
			}
			if finErr := s.financeService.RecordOutcome(txCtx, "reimbursement", item.Amount, "Reimbursement: "+item.Title, recordDate, actorID); finErr != nil {
				return 0, fmt.Errorf("record finance entry: %w", finErr)
			}
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return 0, fmt.Errorf("commit transaction: %w", err)
	}

	for _, item := range updated {
		_ = s.notifyRequester(ctx, item, "reimbursement.paid", "Reimbursement has been marked as paid")
		note := ""
		if request.Notes != nil {
			note = *request.Notes
		}
		s.dispatchStatusNotification(ctx, item.ID, item.Status, note)
	}
	return len(updated), nil
}

func (s *ReimbursementsService) Summary(ctx context.Context, month int, year int, actorID string, perms *rbac.CachedPermissions) (model.ReimbursementSummary, error) {
	employeeID := ""
	if month < 1 {
		month = int(time.Now().Month())
	}
	if year < 1 {
		year = time.Now().Year()
	}

	if !canViewAllReimbursements(perms) {
		employee, err := s.employeesRepo.GetEmployeeByUserID(ctx, actorID)
		if err != nil {
			return model.ReimbursementSummary{}, mapReimbursementError(err)
		}
		employeeID = employee.ID
	}

	return s.repo.Summary(ctx, month, year, employeeID, "")
}

func (s *ReimbursementsService) ensureAccessible(ctx context.Context, item model.Reimbursement, actorID string, perms *rbac.CachedPermissions) error {
	if canViewAllReimbursements(perms) {
		return nil
	}
	employee, err := s.employeesRepo.GetEmployeeByUserID(ctx, actorID)
	if err != nil {
		return mapReimbursementError(err)
	}
	if employee.ID != item.EmployeeID {
		return ErrReimbursementForbidden
	}
	return nil
}

func (s *ReimbursementsService) ensureEditable(ctx context.Context, item model.Reimbursement, actorID string, perms *rbac.CachedPermissions) error {
	if canViewAllReimbursements(perms) {
		return nil
	}
	employee, err := s.employeesRepo.GetEmployeeByUserID(ctx, actorID)
	if err != nil {
		return mapReimbursementError(err)
	}
	if employee.ID != item.EmployeeID {
		return ErrReimbursementForbidden
	}
	if item.Status != "submitted" {
		return ErrReimbursementForbidden
	}
	return nil
}

func (s *ReimbursementsService) notifyApproversForSubmission(ctx context.Context, item model.Reimbursement) error {
	recipients, err := s.authRepo.ListUserIDsByPermission(ctx, "hris:reimbursement:approve")
	if err != nil {
		return err
	}
	return s.sendNotifications(ctx, recipients, "reimbursement.submitted", "New reimbursement submitted", item.Title, "reimbursement", &item.ID)
}

func (s *ReimbursementsService) notifyRequester(ctx context.Context, item model.Reimbursement, notificationType string, title string) error {
	requesterID := item.SubmittedBy
	return s.sendNotifications(ctx, []string{requesterID}, notificationType, title, item.Title+" is now "+item.Status, "reimbursement", &item.ID)
}

func (s *ReimbursementsService) dispatchStatusNotification(ctx context.Context, reimbursementID string, status string, notes string) {
	if len(s.statusNotifiers) == 0 {
		return
	}

	notificationCtx := platformmiddleware.DetachTenantContext(ctx)
	for _, notifier := range s.statusNotifiers {
		if notifier == nil {
			continue
		}
		currentNotifier := notifier
		go currentNotifier.SendReimbursementStatusNotification(notificationCtx, reimbursementID, status, notes)
	}
}

func (s *ReimbursementsService) sendNotifications(ctx context.Context, userIDs []string, notificationType string, title string, message string, referenceType string, referenceID *string) error {
	params := make([]notificationsrepo.CreateParams, 0, len(userIDs))
	for _, userID := range uniqueIDs(userIDs) {
		if strings.TrimSpace(userID) == "" {
			continue
		}
		refType := referenceType
		params = append(params, notificationsrepo.CreateParams{
			UserID:        userID,
			Type:          notificationType,
			Title:         title,
			Message:       message,
			ReferenceType: &refType,
			ReferenceID:   referenceID,
		})
	}
	return s.notificationsService.CreateMany(ctx, params)
}

func uniqueIDs(userIDs []string) []string {
	seen := map[string]struct{}{}
	items := make([]string, 0, len(userIDs))
	for _, userID := range userIDs {
		trimmed := strings.TrimSpace(userID)
		if trimmed == "" {
			continue
		}
		if _, exists := seen[trimmed]; exists {
			continue
		}
		seen[trimmed] = struct{}{}
		items = append(items, trimmed)
	}
	return items
}

func filterKeptAttachments(existing []string, requested []string) ([]string, error) {
	allowed := make(map[string]struct{}, len(existing))
	for _, attachment := range existing {
		normalized := normalizeAttachmentPath(attachment)
		if normalized == "" {
			continue
		}
		allowed[normalized] = struct{}{}
	}

	filtered := make([]string, 0, len(requested))
	seen := make(map[string]struct{}, len(requested))
	for _, attachment := range requested {
		normalized := normalizeAttachmentPath(attachment)
		if normalized == "" {
			continue
		}
		if _, ok := allowed[normalized]; !ok {
			return nil, ErrReimbursementInvalidAttachment
		}
		if _, exists := seen[normalized]; exists {
			continue
		}
		seen[normalized] = struct{}{}
		filtered = append(filtered, normalized)
	}

	return filtered, nil
}

func normalizeAttachmentPath(value string) string {
	return filepath.ToSlash(strings.TrimSpace(value))
}

func diffAttachmentPaths(existing []string, kept []string) []string {
	keptSet := make(map[string]struct{}, len(kept))
	for _, attachment := range kept {
		normalized := normalizeAttachmentPath(attachment)
		if normalized == "" {
			continue
		}
		keptSet[normalized] = struct{}{}
	}

	removed := make([]string, 0)
	for _, attachment := range existing {
		normalized := normalizeAttachmentPath(attachment)
		if normalized == "" {
			continue
		}
		if _, ok := keptSet[normalized]; ok {
			continue
		}
		removed = append(removed, normalized)
	}

	return removed
}

func mapReimbursementError(err error) error {
	switch {
	case errors.Is(err, hrisrepo.ErrReimbursementNotFound):
		return ErrReimbursementNotFound
	case errors.Is(err, hrisrepo.ErrEmployeeNotFound):
		return ErrEmployeeNotFound
	default:
		return err
	}
}

func canViewAllReimbursements(perms *rbac.CachedPermissions) bool {
	return rbac.CanViewAll(perms, "hris:reimbursement:view_all")
}

func canApproveReimbursements(perms *rbac.CachedPermissions) bool {
	return perms != nil && (perms.IsSuperAdmin || perms.Permissions["hris:reimbursement:approve"])
}

func canMarkPaidReimbursements(perms *rbac.CachedPermissions) bool {
	return perms != nil && (perms.IsSuperAdmin || perms.Permissions["hris:reimbursement:mark_paid"])
}
