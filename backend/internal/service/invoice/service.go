// Package invoice bills clients: drafts (often from the milestones of a SOW),
// numbered invoices with a PDF, e-mail, payments and due-date reminders.
package invoice

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	invoicedto "github.com/kana-consultant/kantor/backend/internal/dto/invoice"
	"github.com/kana-consultant/kantor/backend/internal/mail"
	"github.com/kana-consultant/kantor/backend/internal/model"
	authrepo "github.com/kana-consultant/kantor/backend/internal/repository/auth"
	invoicerepo "github.com/kana-consultant/kantor/backend/internal/repository/invoice"
	notificationsrepo "github.com/kana-consultant/kantor/backend/internal/repository/notifications"
	hrisservice "github.com/kana-consultant/kantor/backend/internal/service/hris"
	legalservice "github.com/kana-consultant/kantor/backend/internal/service/legal"
)

const (
	PermissionView   = "operational:invoice:view"
	PermissionManage = "operational:invoice:manage"
	PermissionSend   = "operational:invoice:send"

	sequenceType   = "CLIENT_INVOICE"
	numberCode     = "INV"
	defaultDueDays = 14

	// Reminders: from the day before the due date, then weekly, on weekdays
	// from 09:00 (a wide window, so a restart at nine does not skip a day).
	reminderDaysBefore = 1
	reminderEveryDays  = 7
	reminderFromHour   = 9
	reminderUntilHour  = 16
	reminderNamesMax   = 3
)

var (
	ErrNotFound        = errors.New("invoice tidak ditemukan")
	ErrPaymentNotFound = errors.New("pembayaran tidak ditemukan")
	ErrSOWForbidden    = errors.New("anda tidak memiliki izin memilih dokumen legal")
	ErrStateChanged    = errors.New("invoice berubah atau sedang dikirim; muat ulang lalu coba lagi")
)

type companyProfile interface {
	Profile(ctx context.Context) (authrepo.CompanyProfileRecord, error)
	LogoPNG(ctx context.Context) ([]byte, error)
}

type sequences interface {
	Next(ctx context.Context, docType string, periodKey string) (int, error)
}

type deliveries interface {
	ListByReference(ctx context.Context, referenceType string, referenceID string) ([]model.EmailDelivery, error)
	HasInFlight(ctx context.Context, referenceType string, referenceID string) (bool, error)
}

type recipients interface {
	ListUserIDsByPermission(ctx context.Context, permissionID string) ([]string, error)
}

type notifications interface {
	CreateMany(ctx context.Context, params []notificationsrepo.CreateParams) error
}

type Service struct {
	repo       *invoicerepo.Repository
	sequences  sequences
	company    companyProfile
	deliveries deliveries
	mailer     *hrisservice.DocumentMailer
	users      recipients
	notifs     notifications
	now        func() time.Time
}

func NewService(repo *invoicerepo.Repository, sequences sequences, company companyProfile, deliveries deliveries, mailer *hrisservice.DocumentMailer, users recipients, notifs notifications) *Service {
	return &Service{repo: repo, sequences: sequences, company: company, deliveries: deliveries, mailer: mailer, users: users, notifs: notifs, now: time.Now}
}

func (s *Service) today() string {
	return s.now().In(time.Local).Format(time.DateOnly)
}

// Caller is who makes the change, for the rules that depend on it.
type Caller struct {
	UserID string
	// SeesAllProjects: a super admin; others may only link their own projects.
	SeesAllProjects bool
	// SeesLegal: holds operational:legal_document:view, so may pick a SOW.
	SeesLegal bool
}

func (c Caller) projectScope() string {
	if c.SeesAllProjects {
		return ""
	}
	return c.UserID
}

func mapRepoError(err error) error {
	switch {
	case errors.Is(err, invoicerepo.ErrNotFound):
		return ErrNotFound
	case errors.Is(err, invoicerepo.ErrPaymentNotFound):
		return ErrPaymentNotFound
	case errors.Is(err, invoicerepo.ErrReference):
		return invalid("party_id", "Klien, SOW, atau project tidak ditemukan")
	}
	return err
}

func (s *Service) listItem(row invoicerepo.Row, today string) invoicedto.Invoice {
	item := invoicedto.Invoice{
		ID: row.ID, Status: row.Status, State: stateOf(row, today), Title: row.Title, InvoiceNumber: row.InvoiceNumber,
		PartyID: row.PartyID, PartyName: row.PartyName, SOWDocumentID: row.SOWDocumentID, SOWNumber: row.SOWNumber, SOWTitle: row.SOWTitle,
		ProjectID: row.ProjectID, ProjectName: row.ProjectName, IssueDate: row.IssueDate, DueDate: row.DueDate,
		Currency: row.Currency, Total: row.Total, PaidAmount: row.PaidAmount, OutstandingAmount: row.Total - row.PaidAmount,
		LastSentAt: row.LastSentAt, CreatedAt: row.CreatedAt, UpdatedAt: row.UpdatedAt,
	}
	// The name printed on the invoice stays when the client is renamed.
	if row.BillTo != nil {
		item.PartyName = row.BillTo.Name
	}
	if row.Status == invoicedto.StatusIssued && row.DueDate != nil {
		days := daysBetween(today, *row.DueDate)
		item.DaysLeft = &days
	}
	if row.Status == invoicedto.StatusCancelled {
		item.OutstandingAmount = 0
	}
	return item
}

func (s *Service) List(ctx context.Context, filter invoicerepo.Filter) ([]invoicedto.Invoice, error) {
	filter.Today = s.today()
	rows, err := s.repo.List(ctx, filter)
	if err != nil {
		return nil, err
	}
	items := make([]invoicedto.Invoice, 0, len(rows))
	for _, row := range rows {
		items = append(items, s.listItem(row, filter.Today))
	}
	return items, nil
}

func (s *Service) Summary(ctx context.Context) (invoicedto.Summary, error) {
	return s.repo.Summary(ctx, s.today())
}

func billToOf(row invoicerepo.Row) invoicedto.Contact {
	if row.BillTo != nil {
		return *row.BillTo
	}
	return invoicedto.Contact{Name: row.PartyName, Address: row.PartyAddress, ContactName: row.PartyContact, Email: row.PartyEmail}
}

func (s *Service) issuerOf(ctx context.Context, row invoicerepo.Row) (invoicedto.Contact, error) {
	if row.Issuer != nil {
		return *row.Issuer, nil
	}
	return s.currentIssuer(ctx)
}

func (s *Service) currentIssuer(ctx context.Context) (invoicedto.Contact, error) {
	company, err := s.company.Profile(ctx)
	if err != nil {
		return invoicedto.Contact{}, err
	}
	return invoicedto.Contact{Name: strings.TrimSpace(company.LegalName), Address: strings.TrimSpace(company.Address), Email: strings.TrimSpace(company.HRContactEmail)}, nil
}

func (s *Service) Get(ctx context.Context, id string) (invoicedto.Detail, error) {
	row, err := s.repo.Get(ctx, id)
	if err != nil {
		return invoicedto.Detail{}, mapRepoError(err)
	}
	return s.detail(ctx, row)
}

func (s *Service) detail(ctx context.Context, row invoicerepo.Row) (invoicedto.Detail, error) {
	payments, err := s.repo.ListPayments(ctx, row.ID)
	if err != nil {
		return invoicedto.Detail{}, err
	}
	detail := invoicedto.Detail{
		Invoice: s.listItem(row, s.today()), Items: row.Items, TaxRateBP: row.TaxRateBP, Subtotal: row.Subtotal, TaxAmount: row.TaxAmount,
		PaymentBank: row.PaymentBank, PaymentAccountNumber: row.PaymentAccountNumber, PaymentAccountName: row.PaymentAccountName,
		Notes: row.Notes, BillTo: billToOf(row), Payments: payments, IssuedAt: row.IssuedAt, PaidAt: row.PaidAt,
		Actions: actionsFor(row), Missing: []string{}, DefaultRecipient: row.PartyEmail, Deliveries: []model.EmailDelivery{},
	}
	if row.Status == invoicedto.StatusDraft {
		issuer, err := s.currentIssuer(ctx)
		if err != nil {
			return invoicedto.Detail{}, err
		}
		detail.Missing = missingForIssue(row, issuer)
	}
	if s.mailer != nil {
		if detail.MailReady, err = s.mailer.Ready(ctx); err != nil {
			return invoicedto.Detail{}, err
		}
	}
	if s.deliveries != nil && row.LastSentAt == nil && row.Status == invoicedto.StatusDraft {
		return detail, nil
	}
	if s.deliveries != nil {
		sent, err := s.deliveries.ListByReference(ctx, model.ClientInvoiceReferenceType, row.ID)
		if err != nil {
			return invoicedto.Detail{}, err
		}
		for index := range sent {
			sent[index].Recipient = hrisservice.MaskEmail(sent[index].Recipient)
		}
		detail.Deliveries = append(detail.Deliveries, sent...)
	}
	return detail, nil
}

func (s *Service) Options(ctx context.Context, caller Caller) (invoicedto.Options, error) {
	options, err := s.repo.LastPaymentDefaults(ctx)
	if err != nil {
		return invoicedto.Options{}, err
	}
	if options.Clients, err = s.repo.Clients(ctx); err != nil {
		return invoicedto.Options{}, err
	}
	if options.Projects, err = s.repo.Projects(ctx, caller.projectScope()); err != nil {
		return invoicedto.Options{}, err
	}
	options.SOWs = []invoicedto.SOWOption{}
	if caller.SeesLegal {
		if options.SOWs, err = s.repo.SOWs(ctx); err != nil {
			return invoicedto.Options{}, err
		}
	}
	return options, nil
}

func (s *Service) Prefill(ctx context.Context, sowID string, caller Caller) (invoicedto.SOWPrefill, error) {
	if !caller.SeesLegal {
		return invoicedto.SOWPrefill{}, ErrSOWForbidden
	}
	sow, err := s.repo.GetSOW(ctx, sowID)
	if err != nil {
		if errors.Is(err, invoicerepo.ErrReference) {
			return invoicedto.SOWPrefill{}, invalid("sow_document_id", "SOW tidak ditemukan atau sudah dibatalkan")
		}
		return invoicedto.SOWPrefill{}, err
	}
	billed, err := s.repo.BilledMilestones(ctx, sow.ID)
	if err != nil {
		return invoicedto.SOWPrefill{}, err
	}
	return buildPrefill(sow, billed), nil
}

// params checks the input against the stored invoice (nil for a new one). Only
// a changed SOW or project is checked, so saving a form never fails on a link
// somebody else made.
func (s *Service) params(ctx context.Context, input invoicedto.InvoiceRequest, current *invoicerepo.Row, caller Caller) (invoicerepo.Params, error) {
	if input.IssueDate != nil && input.DueDate != nil && *input.DueDate < *input.IssueDate {
		return invoicerepo.Params{}, invalid("due_date", "Jatuh tempo tidak boleh sebelum tanggal invoice")
	}
	items := make([]invoicedto.Item, 0, len(input.Items))
	for _, item := range input.Items {
		item.Description, item.Milestone = strings.TrimSpace(item.Description), strings.TrimSpace(item.Milestone)
		if item.Description == "" {
			return invoicerepo.Params{}, invalid("items", "Uraian item wajib diisi")
		}
		items = append(items, item)
	}
	sum, err := computeTotals(items, input.TaxRateBP)
	if err != nil {
		return invoicerepo.Params{}, err
	}

	var linkedSOW, linkedProject *string
	if current != nil {
		linkedSOW, linkedProject = current.SOWDocumentID, current.ProjectID
	}
	if input.SOWDocumentID != nil && !sameID(input.SOWDocumentID, linkedSOW) {
		if !caller.SeesLegal {
			return invoicerepo.Params{}, ErrSOWForbidden
		}
		sow, err := s.repo.GetSOW(ctx, *input.SOWDocumentID)
		if errors.Is(err, invoicerepo.ErrReference) {
			return invoicerepo.Params{}, invalid("sow_document_id", "SOW tidak ditemukan atau sudah dibatalkan")
		}
		if err != nil {
			return invoicerepo.Params{}, err
		}
		if sow.PartyID != input.PartyID {
			return invoicerepo.Params{}, invalid("sow_document_id", "SOW ini milik klien lain")
		}
	}
	if input.ProjectID != nil && !sameID(input.ProjectID, linkedProject) {
		allowed, err := s.repo.CanAccessProject(ctx, caller.projectScope(), *input.ProjectID)
		if err != nil {
			return invoicerepo.Params{}, err
		}
		if !allowed {
			return invoicerepo.Params{}, invalid("project_id", "Project tidak ditemukan")
		}
	}
	title := strings.TrimSpace(input.Title)
	if title == "" {
		return invoicerepo.Params{}, invalid("title", "Judul wajib diisi")
	}
	return invoicerepo.Params{
		PartyID: input.PartyID, SOWDocumentID: input.SOWDocumentID, ProjectID: input.ProjectID, Title: title,
		IssueDate: input.IssueDate, DueDate: input.DueDate, Currency: input.Currency, Items: items,
		TaxRateBP: input.TaxRateBP, Subtotal: sum.Subtotal, TaxAmount: sum.Tax, Total: sum.Total,
		PaymentBank: strings.TrimSpace(input.PaymentBank), PaymentAccountNumber: strings.TrimSpace(input.PaymentAccountNumber),
		PaymentAccountName: strings.TrimSpace(input.PaymentAccountName), Notes: strings.TrimSpace(input.Notes),
	}, nil
}

func sameID(a *string, b *string) bool {
	return a != nil && b != nil && strings.EqualFold(*a, *b)
}

func (s *Service) Create(ctx context.Context, input invoicedto.InvoiceRequest, caller Caller) (invoicedto.Detail, error) {
	params, err := s.params(ctx, input, nil, caller)
	if err != nil {
		return invoicedto.Detail{}, err
	}
	id, err := s.repo.Create(ctx, params, caller.UserID)
	if err != nil {
		return invoicedto.Detail{}, mapRepoError(err)
	}
	return s.Get(ctx, id)
}

// change locks the invoice, runs fn, and returns the result. An invoice that
// is being e-mailed is left alone: what the client receives must match.
func (s *Service) change(ctx context.Context, id string, fn func(ctx context.Context, row invoicerepo.Row) error) (invoicedto.Detail, error) {
	err := s.repo.WithTx(ctx, func(txCtx context.Context) error {
		row, err := s.repo.GetForUpdate(txCtx, id)
		if err != nil {
			return err
		}
		busy, err := s.deliveries.HasInFlight(txCtx, model.ClientInvoiceReferenceType, row.ID)
		if err != nil {
			return err
		}
		if busy {
			return ErrStateChanged
		}
		return fn(txCtx, row)
	})
	if err != nil {
		return invoicedto.Detail{}, mapRepoError(err)
	}
	return s.Get(ctx, id)
}

// Update edits a draft, or an issued invoice nobody paid on yet: it keeps its
// number and takes over the current names.
func (s *Service) Update(ctx context.Context, id string, input invoicedto.InvoiceRequest, caller Caller) (invoicedto.Detail, error) {
	return s.change(ctx, id, func(ctx context.Context, row invoicerepo.Row) error {
		if !actionsFor(row).Edit {
			return conflict("Invoice yang sudah dibayar atau dibatalkan tidak bisa diubah")
		}
		if row.Status == invoicedto.StatusIssued && (input.IssueDate == nil || input.DueDate == nil) {
			return invalid("due_date", "Tanggal invoice dan jatuh tempo wajib diisi")
		}
		params, err := s.params(ctx, input, &row, caller)
		if err != nil {
			return err
		}
		if err := s.repo.Update(ctx, row.ID, params); err != nil {
			return err
		}
		if row.Status == invoicedto.StatusDraft {
			return nil
		}
		return s.issue(ctx, row.ID)
	})
}

// Issue numbers a draft and freezes the names on it.
func (s *Service) Issue(ctx context.Context, id string) (invoicedto.Detail, error) {
	return s.change(ctx, id, func(ctx context.Context, row invoicerepo.Row) error {
		if !actionsFor(row).Issue {
			return conflict("Invoice ini sudah terbit atau dibatalkan")
		}
		return s.issue(ctx, row.ID)
	})
}

func (s *Service) issue(ctx context.Context, id string) error {
	row, err := s.repo.Get(ctx, id)
	if err != nil {
		return err
	}
	company, err := s.company.Profile(ctx)
	if err != nil {
		return err
	}
	issuer, err := s.currentIssuer(ctx)
	if err != nil {
		return err
	}
	if missing := missingForIssue(row, issuer); len(missing) > 0 {
		return &RuleError{Code: "INVOICE_INCOMPLETE", Message: "Lengkapi dulu: " + strings.Join(missing, ", ") + ".", Conflict: true}
	}

	issueDate := s.today()
	if row.IssueDate != nil {
		issueDate = *row.IssueDate
	}
	day, err := time.Parse(time.DateOnly, issueDate)
	if err != nil {
		return err
	}
	dueDate := day.AddDate(0, 0, defaultDueDays).Format(time.DateOnly)
	if row.DueDate != nil {
		dueDate = *row.DueDate
	}
	if dueDate < issueDate {
		return invalid("due_date", "Jatuh tempo tidak boleh sebelum tanggal invoice")
	}

	params := invoicerepo.IssueParams{
		IssueDate: issueDate, DueDate: dueDate, Issuer: issuer,
		BillTo: invoicedto.Contact{Name: row.PartyName, Address: row.PartyAddress, ContactName: row.PartyContact, Email: row.PartyEmail},
	}
	if row.InvoiceNumber == nil {
		next, err := s.sequences.Next(ctx, sequenceType, day.Format("2006-01"))
		if err != nil {
			return fmt.Errorf("next invoice number: %w", err)
		}
		params.SeqNo, params.Number = next, legalservice.FormatNumber(numberCode, next, company.DocCode, day)
	}
	return s.repo.SetIssued(ctx, id, params)
}

func (s *Service) Cancel(ctx context.Context, id string) (invoicedto.Detail, error) {
	return s.change(ctx, id, func(ctx context.Context, row invoicerepo.Row) error {
		if !actionsFor(row).Cancel {
			return conflict("Hanya invoice terbit yang belum ada pembayarannya yang bisa dibatalkan")
		}
		return s.repo.SetStatus(ctx, row.ID, invoicedto.StatusCancelled)
	})
}

func (s *Service) Delete(ctx context.Context, id string) error {
	return mapRepoError(s.repo.WithTx(ctx, func(ctx context.Context) error {
		row, err := s.repo.GetForUpdate(ctx, id)
		if err != nil {
			return err
		}
		if !actionsFor(row).Delete {
			return conflict("Hanya draf yang bisa dihapus; batalkan invoice yang sudah terbit")
		}
		return s.repo.Delete(ctx, row.ID)
	}))
}

// AddPayment records money received; the last one settles the invoice.
func (s *Service) AddPayment(ctx context.Context, id string, payment invoicedto.PaymentRequest, actorID string) (invoicedto.Detail, error) {
	payment.Notes = strings.TrimSpace(payment.Notes)
	return s.change(ctx, id, func(ctx context.Context, row invoicerepo.Row) error {
		if err := checkPayment(row, payment, s.today()); err != nil {
			return err
		}
		if err := s.repo.AddPayment(ctx, row.ID, payment, actorID); err != nil {
			return err
		}
		if row.PaidAmount+payment.Amount == row.Total {
			return s.repo.SetStatus(ctx, row.ID, invoicedto.StatusPaid)
		}
		return nil
	})
}

// DeletePayment takes back a wrong entry and reopens a settled invoice.
func (s *Service) DeletePayment(ctx context.Context, id string, paymentID string) (invoicedto.Detail, error) {
	return s.change(ctx, id, func(ctx context.Context, row invoicerepo.Row) error {
		if err := s.repo.DeletePayment(ctx, row.ID, paymentID); err != nil {
			return err
		}
		if row.Status == invoicedto.StatusPaid {
			return s.repo.SetStatus(ctx, row.ID, invoicedto.StatusIssued)
		}
		return nil
	})
}

// File is a rendered invoice.
type File struct {
	Data     []byte
	Filename string
	Number   string
}

func (s *Service) PDF(ctx context.Context, id string) (File, error) {
	row, err := s.repo.Get(ctx, id)
	if err != nil {
		return File{}, mapRepoError(err)
	}
	return s.render(ctx, row)
}

func (s *Service) render(ctx context.Context, row invoicerepo.Row) (File, error) {
	issuer, err := s.issuerOf(ctx, row)
	if err != nil {
		return File{}, err
	}
	// An invoice without a logo is still a valid invoice.
	logo, err := s.company.LogoPNG(ctx)
	if err != nil {
		logo = nil
	}
	data, err := renderPDF(row, billToOf(row), issuer, logo)
	if err != nil {
		return File{}, fmt.Errorf("render invoice %s: %w", row.ID, err)
	}
	file := File{Data: data, Filename: "Invoice-draf.pdf"}
	if row.InvoiceNumber != nil {
		file.Number = *row.InvoiceNumber
		file.Filename = "Invoice-" + strings.ReplaceAll(*row.InvoiceNumber, "/", "-") + ".pdf"
	}
	return file, nil
}

// SendResult is the outcome of an e-mail plus its audit values.
type SendResult struct {
	Sent          bool              `json:"sent"`
	ErrorCategory *string           `json:"error_category"`
	ErrorMessage  *string           `json:"error_message"`
	Invoice       invoicedto.Detail `json:"invoice"`
	Audit         map[string]any    `json:"-"`
}

// Send e-mails the invoice PDF. The recipient rules are those of legal
// documents: through MCP only the client's stored address, named explicitly.
func (s *Service) Send(ctx context.Context, id string, input invoicedto.SendRequest, actorID string, viaMCP bool) (SendResult, error) {
	row, err := s.repo.Get(ctx, id)
	if err != nil {
		return SendResult{}, mapRepoError(err)
	}
	if !actionsFor(row).Send {
		return SendResult{}, conflict("Terbitkan invoice dulu sebelum dikirim")
	}
	ready, err := s.mailer.Ready(ctx)
	if err != nil {
		return SendResult{}, err
	}
	if !ready {
		return SendResult{}, hrisservice.ErrDocumentMailNotReady
	}
	address := strings.ToLower(strings.TrimSpace(input.Recipient))
	if err := mail.ValidateAddress(address); err != nil {
		return SendResult{}, invalid("recipient", "Alamat email tidak valid")
	}
	if err := legalservice.CheckSendRecipient(row.PartyEmail, address, input.ExpectedRecipient, viaMCP); err != nil {
		return SendResult{}, err
	}
	file, err := s.render(ctx, row)
	if err != nil {
		return SendResult{}, err
	}
	billTo := billToOf(row)
	issuer, err := s.issuerOf(ctx, row)
	if err != nil {
		return SendResult{}, err
	}
	queued, err := s.mailer.Enqueue(ctx, hrisservice.DocumentMail{
		Kind: model.EmailDeliveryKindInvoice, ReferenceType: model.ClientInvoiceReferenceType, ReferenceID: row.ID,
		Recipient: hrisservice.ResolvedRecipient{EmployeeName: billTo.Name, Address: address, Source: model.EmailRecipientSourceParty},
		Subject:   fmt.Sprintf("Invoice %s dari %s", file.Number, issuer.Name),
		ParagraphsID: []string{
			fmt.Sprintf("Terlampir Invoice No. %s untuk %s, jatuh tempo %s.", file.Number, row.Title, longDate(row.DueDate)),
			"Nilai tagihan dan rekening pembayaran ada di lampiran.",
		},
		ParagraphsEN: []string{
			fmt.Sprintf("Please find attached Invoice No. %s for %s, due on %s.", file.Number, row.Title, longDateEN(row.DueDate)),
			"The amount and the payment account are in the attachment.",
		},
		Attachments: []mail.Attachment{{Filename: file.Filename, ContentType: "application/pdf", Data: file.Data}},
		RequestedBy: actorID,
	})
	if err != nil {
		return SendResult{}, err
	}
	// The queued row blocks edits from here on; make sure none slipped in
	// before it.
	current, err := s.repo.Get(ctx, id)
	if err != nil || !current.UpdatedAt.Equal(row.UpdatedAt) {
		s.mailer.CancelQueued(ctx, queued.Delivery.ID, "invoice berubah sebelum dikirim")
		if err != nil {
			return SendResult{}, mapRepoError(err)
		}
		return SendResult{}, ErrStateChanged
	}

	delivery, sendErr := s.mailer.DeliverQueued(ctx, queued)
	result := SendResult{Audit: map[string]any{
		"invoice_number": file.Number, "recipient": hrisservice.MaskEmail(address),
		"recipient_is_party_email": strings.EqualFold(address, row.PartyEmail), "delivery_id": delivery.ID,
	}}
	if viaMCP {
		result.Audit["via"] = "mcp"
	}
	if sendErr != nil {
		classified, ok := mail.AsSendError(sendErr)
		if !ok || delivery.ID == "" {
			return SendResult{}, sendErr
		}
		category, message := string(classified.Category), classified.Message()
		result.ErrorCategory, result.ErrorMessage = &category, &message
		result.Audit["status"], result.Audit["error_category"] = model.EmailDeliveryStatusFailed, category
	} else {
		result.Sent = true
		result.Audit["status"] = model.EmailDeliveryStatusSent
		// The mail is out; failing here would only invite a second one.
		if err := s.repo.MarkSent(ctx, row.ID, s.now()); err != nil {
			slog.ErrorContext(ctx, "invoice e-mailed but not marked sent", "invoice_id", row.ID, "error", err)
		}
	}
	result.Invoice, err = s.Get(ctx, id)
	return result, err
}

// RunReminder tells everyone who manages invoices which ones are due or late:
// one message per person, and the same invoice again after a week.
func (s *Service) RunReminder(ctx context.Context, now time.Time) error {
	local := now.In(time.Local)
	if local.Weekday() == time.Saturday || local.Weekday() == time.Sunday || local.Hour() < reminderFromHour || local.Hour() >= reminderUntilHour {
		return nil
	}
	today := local.Format(time.DateOnly)
	due, err := s.repo.ListToRemind(ctx, local.AddDate(0, 0, reminderDaysBefore).Format(time.DateOnly), local.AddDate(0, 0, -reminderEveryDays).Format(time.DateOnly))
	if err != nil || len(due) == 0 {
		return err
	}
	users, err := s.users.ListUserIDsByPermission(ctx, PermissionManage)
	if err != nil || len(users) == 0 {
		return err
	}
	ids := make([]string, 0, len(due))
	for _, row := range due {
		ids = append(ids, row.ID)
	}
	// Marked first, so a failing send is not repeated every few minutes.
	if err := s.repo.MarkReminded(ctx, ids, today); err != nil {
		return err
	}
	title, message := reminderText(due, today)
	referenceType := model.ClientInvoiceReferenceType
	var referenceID *string
	if len(due) == 1 {
		referenceID = &due[0].ID
	}
	params := make([]notificationsrepo.CreateParams, 0, len(users))
	for _, userID := range users {
		params = append(params, notificationsrepo.CreateParams{
			UserID: userID, Type: "invoice.due", Title: title, Message: message, ReferenceType: &referenceType, ReferenceID: referenceID,
		})
	}
	return s.notifs.CreateMany(ctx, params)
}

func reminderText(due []invoicerepo.Row, today string) (string, string) {
	parts := make([]string, 0, reminderNamesMax+1)
	for index, row := range due {
		if index == reminderNamesMax {
			parts = append(parts, fmt.Sprintf("dan %d lainnya", len(due)-reminderNamesMax))
			break
		}
		when := "jatuh tempo hari ini"
		switch days := daysBetween(today, *row.DueDate); {
		case days > 0:
			when = "jatuh tempo besok"
		case days < 0:
			when = fmt.Sprintf("lewat %d hari", -days)
		}
		parts = append(parts, fmt.Sprintf("%s %s (%s, %s)", *row.InvoiceNumber, billToOf(row).Name, FormatMoney(row.Currency, row.Total-row.PaidAmount), when))
	}
	return fmt.Sprintf("%d invoice perlu ditagih", len(due)), strings.Join(parts, ", ") + "."
}
