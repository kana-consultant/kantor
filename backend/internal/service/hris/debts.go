package hris

import (
	"context"
	"errors"
	"log/slog"
	"strings"
	"time"

	hrisdto "github.com/kana-consultant/kantor/backend/internal/dto/hris"
	"github.com/kana-consultant/kantor/backend/internal/model"
	"github.com/kana-consultant/kantor/backend/internal/rbac"
	hrisrepo "github.com/kana-consultant/kantor/backend/internal/repository/hris"
	notificationsrepo "github.com/kana-consultant/kantor/backend/internal/repository/notifications"
)

// Kasbon errors carry the message the user sees.
var (
	ErrDebtNotFound            = errors.New("kasbon tidak ditemukan")
	ErrDebtInstallmentNotFound = errors.New("cicilan tidak ditemukan")
	ErrDebtForbidden           = errors.New("kamu tidak punya akses ke kasbon ini")
	ErrDebtInvalidState        = errors.New("aksi ini tidak bisa dilakukan pada status kasbon sekarang")
	ErrDebtNoEmployeeProfile   = errors.New("akunmu belum terhubung ke data karyawan; minta HR menghubungkannya dulu")
	ErrDebtOverpaid            = errors.New("nominal cicilan melebihi sisa utang")
	ErrDebtAttachmentLimit     = errors.New("lampiran sudah mencapai batas")
	ErrDebtRepaymentTooLarge   = errors.New("nominal melebihi sisa utang setelah dikurangi bukti cicilan yang masih menunggu verifikasi")
)

// DebtValidationError is a 400 with the offending field.
type DebtValidationError struct {
	Field   string
	Message string
}

func (e *DebtValidationError) Error() string { return e.Message }

const (
	maxDebtAttachments        = 10
	maxInstallmentAttachments = 5
	debtPermViewAll           = "hris:debt:view_all"
	debtPermManage            = "hris:debt:manage"
)

type debtsRepository interface {
	List(ctx context.Context, filter hrisrepo.DebtFilter) ([]model.Debt, int64, error)
	Get(ctx context.Context, id string) (model.Debt, error)
	GetForUpdate(ctx context.Context, id string) (model.Debt, error)
	Create(ctx context.Context, params hrisrepo.DebtParams) (string, error)
	Update(ctx context.Context, id string, params hrisrepo.DebtParams) error
	Review(ctx context.Context, id string, status string, actorID string, notes string) error
	Cancel(ctx context.Context, id string) error
	Disburse(ctx context.Context, id string, on string, actorID string, notes string) error
	SetPaidOff(ctx context.Context, id string, paidOff bool) error
	Delete(ctx context.Context, id string) error
	AddAttachments(ctx context.Context, id string, paths []string) error
	ListInstallments(ctx context.Context, debtID string) ([]model.DebtInstallment, error)
	GetInstallment(ctx context.Context, debtID string, installmentID string) (model.DebtInstallment, error)
	CreateInstallment(ctx context.Context, debtID string, params hrisrepo.InstallmentParams) (string, error)
	DeleteInstallment(ctx context.Context, debtID string, installmentID string) error
	AddInstallmentAttachments(ctx context.Context, debtID string, installmentID string, paths []string) error
	ReviewInstallment(ctx context.Context, debtID string, installmentID string, status string, actorID string, notes string) error
	Summary(ctx context.Context, ownerUserID string) (model.DebtSummary, error)
	WithTx(ctx context.Context, fn func(ctx context.Context) error) error
}

type debtsEmployeesRepository interface {
	GetEmployeeByID(ctx context.Context, employeeID string) (model.Employee, error)
	GetEmployeeByUserID(ctx context.Context, userID string) (model.Employee, error)
}

type debtsNotifier interface {
	CreateMany(ctx context.Context, params []notificationsrepo.CreateParams) error
}

type debtsRecipients interface {
	ListUserIDsByPermission(ctx context.Context, permissionID string) ([]string, error)
}

type DebtsService struct {
	repo       debtsRepository
	employees  debtsEmployeesRepository
	notifier   debtsNotifier
	recipients debtsRecipients
	now        func() time.Time
}

func NewDebtsService(repo debtsRepository, employees debtsEmployeesRepository) *DebtsService {
	return &DebtsService{repo: repo, employees: employees, now: time.Now}
}

// SetNotifications turns on in-app notifications: HR (hris:debt:manage) hears
// about new requests and repayment proofs, the borrower about every decision.
func (s *DebtsService) SetNotifications(notifier debtsNotifier, recipients debtsRecipients) {
	s.notifier = notifier
	s.recipients = recipients
}

// debtAccess is what the caller may do with kasbon in general.
type debtAccess struct {
	actorID string
	manage  bool
	viewAll bool
}

func accessOf(actorID string, perms *rbac.CachedPermissions) debtAccess {
	manage := perms != nil && (perms.IsSuperAdmin || perms.Permissions[debtPermManage])
	return debtAccess{
		actorID: actorID,
		manage:  manage,
		// Managing kasbon means seeing all of it.
		viewAll: manage || rbac.CanViewAll(perms, debtPermViewAll),
	}
}

func (a debtAccess) owns(debt model.Debt) bool {
	return debt.Kind == model.DebtKindEmployee && debt.EmployeeUserID != nil && strings.TrimSpace(*debt.EmployeeUserID) == a.actorID
}

func (a debtAccess) canSee(debt model.Debt) bool {
	return a.viewAll || a.owns(debt)
}

func (s *DebtsService) List(ctx context.Context, query hrisdto.ListDebtsQuery, actorID string, perms *rbac.CachedPermissions) ([]model.Debt, int64, int, int, error) {
	access := accessOf(actorID, perms)
	page, perPage := query.Page, query.PerPage
	if page < 1 {
		page = 1
	}
	if perPage < 1 {
		perPage = 20
	}
	filter := hrisrepo.DebtFilter{
		Kind:       query.Kind,
		Status:     query.Status,
		EmployeeID: query.EmployeeID,
		Search:     query.Search,
		Limit:      perPage,
		Offset:     (page - 1) * perPage,
	}
	if !access.viewAll {
		filter.OwnerUserID = actorID
		filter.Kind = model.DebtKindEmployee
		filter.EmployeeID = ""
	}
	items, total, err := s.repo.List(ctx, filter)
	return items, total, page, perPage, err
}

func (s *DebtsService) Summary(ctx context.Context, actorID string, perms *rbac.CachedPermissions) (model.DebtSummary, error) {
	owner := ""
	if !accessOf(actorID, perms).viewAll {
		owner = actorID
	}
	return s.repo.Summary(ctx, owner)
}

func (s *DebtsService) Get(ctx context.Context, id string, actorID string, perms *rbac.CachedPermissions) (hrisdto.DebtDetail, error) {
	access := accessOf(actorID, perms)
	debt, err := s.repo.Get(ctx, id)
	if err != nil {
		return hrisdto.DebtDetail{}, mapDebtError(err)
	}
	if !access.canSee(debt) {
		// Hide other people's kasbon instead of confirming they exist.
		return hrisdto.DebtDetail{}, ErrDebtNotFound
	}
	return s.detail(ctx, debt, access)
}

func (s *DebtsService) detail(ctx context.Context, debt model.Debt, access debtAccess) (hrisdto.DebtDetail, error) {
	installments, err := s.repo.ListInstallments(ctx, debt.ID)
	if err != nil {
		return hrisdto.DebtDetail{}, err
	}
	views := make([]hrisdto.DebtInstallmentView, 0, len(installments))
	for _, installment := range installments {
		views = append(views, hrisdto.DebtInstallmentView{DebtInstallment: installment, Actions: installmentActionsFor(debt, installment, access)})
	}
	return hrisdto.DebtDetail{Debt: debt, Installments: views, Actions: actionsFor(debt, access)}, nil
}

func actionsFor(debt model.Debt, access debtAccess) hrisdto.DebtActions {
	return hrisdto.DebtActions{
		Edit:              canEditDebt(debt, access),
		Delete:            canDeleteDebt(debt, access),
		Cancel:            canCancelDebt(debt, access),
		Review:            access.manage && debt.Kind == model.DebtKindEmployee && debt.Status == model.DebtStatusSubmitted,
		Disburse:          access.manage && debt.Kind == model.DebtKindEmployee && debt.Status == model.DebtStatusApproved,
		AddAttachments:    canAttachToDebt(debt, access),
		RecordInstallment: access.manage && debt.Status == model.DebtStatusActive,
		ManageInstallment: access.manage && (debt.Status == model.DebtStatusActive || debt.Status == model.DebtStatusPaidOff),
		SubmitRepayment:   access.owns(debt) && debt.Status == model.DebtStatusActive,
	}
}

// installmentActionsFor: HR reviews pending proofs and corrects any entry; the
// employee who sent a pending proof may add files to it or withdraw it.
func installmentActionsFor(debt model.Debt, installment model.DebtInstallment, access debtAccess) hrisdto.DebtInstallmentActions {
	manage := actionsFor(debt, access).ManageInstallment
	pending := installment.Status == model.DebtInstallmentPending
	ownPending := pending && access.owns(debt) && installment.SubmittedBy != nil && *installment.SubmittedBy == access.actorID
	return hrisdto.DebtInstallmentActions{
		Review:         manage && pending && debt.Status == model.DebtStatusActive,
		Withdraw:       ownPending,
		AddAttachments: manage || ownPending,
		Delete:         manage,
	}
}

// canEditDebt: a kasbon request until it is reviewed (by its owner or HR),
// an external debt until its first installment (HR only).
func canEditDebt(debt model.Debt, access debtAccess) bool {
	switch debt.Kind {
	case model.DebtKindEmployee:
		return debt.Status == model.DebtStatusSubmitted && (access.manage || access.owns(debt))
	case model.DebtKindExternal:
		return access.manage && debt.Status == model.DebtStatusActive && debt.InstallmentCount == 0
	}
	return false
}

// canDeleteDebt: only records no money has moved on (HR only). An active
// kasbon was paid out, so it stays.
func canDeleteDebt(debt model.Debt, access debtAccess) bool {
	if !access.manage || debt.InstallmentCount > 0 {
		return false
	}
	if debt.Kind == model.DebtKindExternal {
		return true
	}
	switch debt.Status {
	case model.DebtStatusSubmitted, model.DebtStatusApproved, model.DebtStatusRejected, model.DebtStatusCancelled:
		return true
	}
	return false
}

// canCancelDebt: the owner withdraws a request before it is reviewed; HR can
// also cancel an approved kasbon that was not paid out.
func canCancelDebt(debt model.Debt, access debtAccess) bool {
	if debt.Kind != model.DebtKindEmployee {
		return false
	}
	switch debt.Status {
	case model.DebtStatusSubmitted:
		return access.manage || access.owns(debt)
	case model.DebtStatusApproved:
		return access.manage
	}
	return false
}

func canAttachToDebt(debt model.Debt, access debtAccess) bool {
	if access.manage {
		return debt.Status != model.DebtStatusRejected && debt.Status != model.DebtStatusCancelled
	}
	return access.owns(debt) && debt.Status == model.DebtStatusSubmitted
}

func (s *DebtsService) Create(ctx context.Context, request hrisdto.CreateDebtRequest, actorID string, perms *rbac.CachedPermissions) (hrisdto.DebtDetail, error) {
	access := accessOf(actorID, perms)
	params := hrisrepo.DebtParams{
		Kind:                request.Kind,
		Title:               strings.TrimSpace(request.Title),
		PrincipalAmount:     request.PrincipalAmount,
		PlannedInstallments: request.PlannedInstallments,
		DueDate:             trimmedDate(request.DueDate),
		Notes:               strings.TrimSpace(request.Notes),
		RequestedBy:         actorID,
	}

	switch request.Kind {
	case model.DebtKindEmployee:
		employeeID, err := s.kasbonEmployee(ctx, strings.TrimSpace(request.EmployeeID), access)
		if err != nil {
			return hrisdto.DebtDetail{}, err
		}
		params.EmployeeID = &employeeID
		params.Status = model.DebtStatusSubmitted
	case model.DebtKindExternal:
		if !access.manage {
			return hrisdto.DebtDetail{}, ErrDebtForbidden
		}
		params.CounterpartyName = strings.TrimSpace(request.CounterpartyName)
		params.CounterpartyContact = strings.TrimSpace(request.CounterpartyContact)
		if params.CounterpartyName == "" {
			return hrisdto.DebtDetail{}, &DebtValidationError{Field: "counterparty_name", Message: "nama pihak pemberi pinjaman wajib diisi"}
		}
		params.DisbursedOn = trimmedDate(request.ReceivedOn)
		if params.DisbursedOn == nil {
			return hrisdto.DebtDetail{}, &DebtValidationError{Field: "received_on", Message: "tanggal dana diterima wajib diisi"}
		}
		params.Status = model.DebtStatusActive
	}

	id, err := s.repo.Create(ctx, params)
	if err != nil {
		return hrisdto.DebtDetail{}, err
	}
	detail, err := s.Get(ctx, id, actorID, perms)
	if err == nil && detail.Kind == model.DebtKindEmployee {
		s.notifyManagers(ctx, actorID, detail.Debt, "debt.submitted", "Pengajuan kasbon baru",
			detail.EmployeeName+" mengajukan kasbon "+formatRupiahAmount(detail.PrincipalAmount)+": "+detail.Title+".")
	}
	return detail, err
}

// kasbonEmployee resolves who borrows: HR picks any employee, everyone else
// files for themselves.
func (s *DebtsService) kasbonEmployee(ctx context.Context, requested string, access debtAccess) (string, error) {
	if access.manage && requested != "" {
		employee, err := s.employees.GetEmployeeByID(ctx, requested)
		if err != nil {
			if errors.Is(err, hrisrepo.ErrEmployeeNotFound) {
				return "", &DebtValidationError{Field: "employee_id", Message: "karyawan tidak ditemukan"}
			}
			return "", err
		}
		return employee.ID, nil
	}
	own, err := s.employees.GetEmployeeByUserID(ctx, access.actorID)
	if err != nil {
		if errors.Is(err, hrisrepo.ErrEmployeeNotFound) {
			if access.manage {
				return "", &DebtValidationError{Field: "employee_id", Message: "pilih karyawan yang meminjam"}
			}
			return "", ErrDebtNoEmployeeProfile
		}
		return "", err
	}
	if requested != "" && requested != own.ID {
		return "", ErrDebtForbidden
	}
	return own.ID, nil
}

func (s *DebtsService) Update(ctx context.Context, id string, request hrisdto.UpdateDebtRequest, actorID string, perms *rbac.CachedPermissions) (hrisdto.DebtDetail, error) {
	access := accessOf(actorID, perms)
	err := s.repo.WithTx(ctx, func(ctx context.Context) error {
		debt, err := s.lockVisible(ctx, id, access)
		if err != nil {
			return err
		}
		if !canEditDebt(debt, access) {
			return ErrDebtInvalidState
		}
		params := hrisrepo.DebtParams{
			Title:               strings.TrimSpace(request.Title),
			PrincipalAmount:     request.PrincipalAmount,
			PlannedInstallments: request.PlannedInstallments,
			DueDate:             trimmedDate(request.DueDate),
			Notes:               strings.TrimSpace(request.Notes),
		}
		if debt.Kind == model.DebtKindExternal {
			params.CounterpartyName = strings.TrimSpace(request.CounterpartyName)
			params.CounterpartyContact = strings.TrimSpace(request.CounterpartyContact)
			params.DisbursedOn = trimmedDate(request.ReceivedOn)
			if params.CounterpartyName == "" {
				return &DebtValidationError{Field: "counterparty_name", Message: "nama pihak pemberi pinjaman wajib diisi"}
			}
		}
		return s.repo.Update(ctx, id, params)
	})
	if err != nil {
		return hrisdto.DebtDetail{}, mapDebtError(err)
	}
	return s.Get(ctx, id, actorID, perms)
}

// Delete returns the stored proof files, for the handler to remove.
func (s *DebtsService) Delete(ctx context.Context, id string, actorID string, perms *rbac.CachedPermissions) ([]string, error) {
	access := accessOf(actorID, perms)
	var files []string
	err := s.repo.WithTx(ctx, func(ctx context.Context) error {
		debt, err := s.lockVisible(ctx, id, access)
		if err != nil {
			return err
		}
		if !canDeleteDebt(debt, access) {
			return ErrDebtInvalidState
		}
		files = debt.Attachments
		return s.repo.Delete(ctx, id)
	})
	return files, mapDebtError(err)
}

func (s *DebtsService) Cancel(ctx context.Context, id string, actorID string, perms *rbac.CachedPermissions) (hrisdto.DebtDetail, error) {
	access := accessOf(actorID, perms)
	return s.transition(ctx, id, access, perms, func(ctx context.Context, debt model.Debt) error {
		if !canCancelDebt(debt, access) {
			return ErrDebtInvalidState
		}
		return s.repo.Cancel(ctx, id)
	})
}

func (s *DebtsService) Review(ctx context.Context, id string, request hrisdto.ReviewDebtRequest, actorID string, perms *rbac.CachedPermissions) (hrisdto.DebtDetail, error) {
	access := accessOf(actorID, perms)
	detail, err := s.transition(ctx, id, access, perms, func(ctx context.Context, debt model.Debt) error {
		if !actionsFor(debt, access).Review {
			return ErrDebtInvalidState
		}
		return s.repo.Review(ctx, id, request.Decision, actorID, strings.TrimSpace(request.Notes))
	})
	if err == nil {
		if request.Decision == model.DebtStatusApproved {
			s.notifyBorrower(ctx, actorID, detail.Debt, "debt.approved", "Kasbon disetujui",
				detail.Title+" ("+formatRupiahAmount(detail.PrincipalAmount)+") disetujui. Kamu akan dikabari saat dana ditransfer.")
		} else {
			s.notifyBorrower(ctx, actorID, detail.Debt, "debt.rejected", "Kasbon ditolak", detail.Title+" ditolak"+withReason(request.Notes))
		}
	}
	return detail, err
}

func (s *DebtsService) Disburse(ctx context.Context, id string, request hrisdto.DisburseDebtRequest, actorID string, perms *rbac.CachedPermissions) (hrisdto.DebtDetail, error) {
	access := accessOf(actorID, perms)
	detail, err := s.transition(ctx, id, access, perms, func(ctx context.Context, debt model.Debt) error {
		if !actionsFor(debt, access).Disburse {
			return ErrDebtInvalidState
		}
		if err := s.notInFuture(request.DisbursedOn, "disbursed_on"); err != nil {
			return err
		}
		return s.repo.Disburse(ctx, id, request.DisbursedOn, actorID, strings.TrimSpace(request.Notes))
	})
	if err == nil {
		s.notifyBorrower(ctx, actorID, detail.Debt, "debt.disbursed", "Dana kasbon sudah ditransfer",
			formatRupiahAmount(detail.PrincipalAmount)+" untuk "+detail.Title+" sudah dicairkan. Cicilanmu tercatat di halaman Kasbon.")
	}
	return detail, err
}

// AddAttachments stores already-saved proof files on the debt.
func (s *DebtsService) AddAttachments(ctx context.Context, id string, paths []string, actorID string, perms *rbac.CachedPermissions) (hrisdto.DebtDetail, error) {
	access := accessOf(actorID, perms)
	return s.transition(ctx, id, access, perms, func(ctx context.Context, debt model.Debt) error {
		if !canAttachToDebt(debt, access) {
			return ErrDebtInvalidState
		}
		if len(debt.Attachments)+len(paths) > maxDebtAttachments {
			return ErrDebtAttachmentLimit
		}
		return s.repo.AddAttachments(ctx, id, paths)
	})
}

// RecordInstallment adds a repayment; the debt is paid off once nothing is
// left.
func (s *DebtsService) RecordInstallment(ctx context.Context, id string, request hrisdto.CreateDebtInstallmentRequest, actorID string, perms *rbac.CachedPermissions) (hrisdto.DebtDetail, string, error) {
	access := accessOf(actorID, perms)
	var installmentID string
	detail, err := s.transition(ctx, id, access, perms, func(ctx context.Context, debt model.Debt) error {
		if !actionsFor(debt, access).RecordInstallment {
			return ErrDebtInvalidState
		}
		if request.Amount > debt.OutstandingAmount {
			return ErrDebtOverpaid
		}
		if err := s.checkPaymentDate(debt, request.PaidOn); err != nil {
			return err
		}
		var err error
		installmentID, err = s.repo.CreateInstallment(ctx, id, hrisrepo.InstallmentParams{
			PaidOn:     request.PaidOn,
			Amount:     request.Amount,
			Method:     request.Method,
			Notes:      strings.TrimSpace(request.Notes),
			Status:     model.DebtInstallmentConfirmed,
			RecordedBy: actorID,
		})
		if err != nil {
			return err
		}
		if request.Amount == debt.OutstandingAmount {
			return s.repo.SetPaidOff(ctx, id, true)
		}
		return nil
	})
	if err == nil {
		s.notifyInstallmentCounted(ctx, actorID, detail, request.Amount, "debt.installment_recorded", "Cicilan kasbon tercatat")
	}
	return detail, installmentID, err
}

// SubmitRepayment: the borrower sends their own repayment proof; it counts
// once HR confirms it.
func (s *DebtsService) SubmitRepayment(ctx context.Context, id string, request hrisdto.CreateDebtInstallmentRequest, actorID string, perms *rbac.CachedPermissions) (hrisdto.DebtDetail, string, error) {
	access := accessOf(actorID, perms)
	var installmentID string
	detail, err := s.transition(ctx, id, access, perms, func(ctx context.Context, debt model.Debt) error {
		if !actionsFor(debt, access).SubmitRepayment {
			return ErrDebtInvalidState
		}
		if request.Amount > debt.OutstandingAmount-debt.PendingAmount {
			return ErrDebtRepaymentTooLarge
		}
		if err := s.checkPaymentDate(debt, request.PaidOn); err != nil {
			return err
		}
		var err error
		installmentID, err = s.repo.CreateInstallment(ctx, id, hrisrepo.InstallmentParams{
			PaidOn:      request.PaidOn,
			Amount:      request.Amount,
			Method:      request.Method,
			Notes:       strings.TrimSpace(request.Notes),
			Status:      model.DebtInstallmentPending,
			SubmittedBy: actorID,
		})
		return err
	})
	if err == nil {
		s.notifyManagers(ctx, actorID, detail.Debt, "debt.repayment_submitted", "Bukti cicilan kasbon baru",
			detail.EmployeeName+" mengirim bukti cicilan "+formatRupiahAmount(request.Amount)+" untuk "+detail.Title+". Periksa dan konfirmasi.")
	}
	return detail, installmentID, err
}

// ReviewInstallment confirms (it then counts, and may pay the debt off) or
// rejects an employee's repayment proof.
func (s *DebtsService) ReviewInstallment(ctx context.Context, id string, installmentID string, request hrisdto.ReviewDebtInstallmentRequest, actorID string, perms *rbac.CachedPermissions) (hrisdto.DebtDetail, error) {
	access := accessOf(actorID, perms)
	notes := strings.TrimSpace(request.Notes)
	var amount int64
	detail, err := s.transition(ctx, id, access, perms, func(ctx context.Context, debt model.Debt) error {
		installment, err := s.repo.GetInstallment(ctx, id, installmentID)
		if err != nil {
			return err
		}
		if !installmentActionsFor(debt, installment, access).Review {
			return ErrDebtInvalidState
		}
		amount = installment.Amount
		if request.Decision == model.DebtInstallmentRejected {
			if notes == "" {
				return &DebtValidationError{Field: "notes", Message: "tulis alasan penolakan supaya karyawan tahu"}
			}
			return s.repo.ReviewInstallment(ctx, id, installmentID, model.DebtInstallmentRejected, actorID, notes)
		}
		if installment.Amount > debt.OutstandingAmount {
			return ErrDebtOverpaid
		}
		if err := s.repo.ReviewInstallment(ctx, id, installmentID, model.DebtInstallmentConfirmed, actorID, notes); err != nil {
			return err
		}
		if installment.Amount == debt.OutstandingAmount {
			return s.repo.SetPaidOff(ctx, id, true)
		}
		return nil
	})
	if err == nil {
		if request.Decision == model.DebtInstallmentRejected {
			s.notifyBorrower(ctx, actorID, detail.Debt, "debt.repayment_rejected", "Bukti cicilan ditolak",
				"Bukti cicilan "+formatRupiahAmount(amount)+" untuk "+detail.Title+" ditolak"+withReason(notes))
		} else {
			s.notifyInstallmentCounted(ctx, actorID, detail, amount, "debt.repayment_confirmed", "Bukti cicilan dikonfirmasi")
		}
	}
	return detail, err
}

func (s *DebtsService) AddInstallmentAttachments(ctx context.Context, id string, installmentID string, paths []string, actorID string, perms *rbac.CachedPermissions) (hrisdto.DebtDetail, error) {
	access := accessOf(actorID, perms)
	return s.transition(ctx, id, access, perms, func(ctx context.Context, debt model.Debt) error {
		installment, err := s.repo.GetInstallment(ctx, id, installmentID)
		if err != nil {
			return err
		}
		if !installmentActionsFor(debt, installment, access).AddAttachments {
			return ErrDebtInvalidState
		}
		if len(installment.Attachments)+len(paths) > maxInstallmentAttachments {
			return ErrDebtAttachmentLimit
		}
		return s.repo.AddInstallmentAttachments(ctx, id, installmentID, paths)
	})
}

// DeleteInstallment corrects a wrong entry; a paid-off debt reopens. It
// returns the installment's proof files, for the handler to remove.
func (s *DebtsService) DeleteInstallment(ctx context.Context, id string, installmentID string, actorID string, perms *rbac.CachedPermissions) (hrisdto.DebtDetail, []string, error) {
	access := accessOf(actorID, perms)
	var files []string
	detail, err := s.transition(ctx, id, access, perms, func(ctx context.Context, debt model.Debt) error {
		installment, err := s.repo.GetInstallment(ctx, id, installmentID)
		if err != nil {
			return err
		}
		actions := installmentActionsFor(debt, installment, access)
		if !actions.Delete && !actions.Withdraw {
			return ErrDebtInvalidState
		}
		if err := s.repo.DeleteInstallment(ctx, id, installmentID); err != nil {
			return err
		}
		files = installment.Attachments
		if debt.Status == model.DebtStatusPaidOff && installment.Status == model.DebtInstallmentConfirmed {
			return s.repo.SetPaidOff(ctx, id, false)
		}
		return nil
	})
	return detail, files, err
}

// transition locks the debt, checks the caller may see it, runs fn and
// returns the updated detail.
func (s *DebtsService) transition(ctx context.Context, id string, access debtAccess, perms *rbac.CachedPermissions, fn func(ctx context.Context, debt model.Debt) error) (hrisdto.DebtDetail, error) {
	err := s.repo.WithTx(ctx, func(ctx context.Context) error {
		debt, err := s.lockVisible(ctx, id, access)
		if err != nil {
			return err
		}
		return fn(ctx, debt)
	})
	if err != nil {
		return hrisdto.DebtDetail{}, mapDebtError(err)
	}
	return s.Get(ctx, id, access.actorID, perms)
}

func (s *DebtsService) lockVisible(ctx context.Context, id string, access debtAccess) (model.Debt, error) {
	debt, err := s.repo.GetForUpdate(ctx, id)
	if err != nil {
		return model.Debt{}, err
	}
	if !access.canSee(debt) {
		return model.Debt{}, ErrDebtNotFound
	}
	return debt, nil
}

// notInFuture rejects a payment date after today (WIB).
func (s *DebtsService) notInFuture(date string, field string) error {
	if date > jakartaToday(s.now()).Format("2006-01-02") {
		return &DebtValidationError{Field: field, Message: "tanggal tidak boleh di masa depan"}
	}
	return nil
}

// checkPaymentDate: not in the future, not before the payout.
func (s *DebtsService) checkPaymentDate(debt model.Debt, paidOn string) error {
	if err := s.notInFuture(paidOn, "paid_on"); err != nil {
		return err
	}
	if debt.DisbursedOn != nil && paidOn < *debt.DisbursedOn {
		return &DebtValidationError{Field: "paid_on", Message: "tanggal bayar tidak boleh sebelum tanggal pencairan (" + *debt.DisbursedOn + ")"}
	}
	return nil
}

func (s *DebtsService) notifyInstallmentCounted(ctx context.Context, actorID string, detail hrisdto.DebtDetail, amount int64, kind string, title string) {
	message := formatRupiahAmount(amount) + " untuk " + detail.Title + " tercatat. Sisa " + formatRupiahAmount(detail.OutstandingAmount) + "."
	if detail.Status == model.DebtStatusPaidOff {
		kind, title = "debt.paid_off", "Kasbon lunas"
		message = detail.Title + " sudah lunas. Terima kasih."
	}
	s.notifyBorrower(ctx, actorID, detail.Debt, kind, title, message)
}

// notifyBorrower tells the employee of a kasbon (not the actor themselves).
// Notifications never fail the action they report.
func (s *DebtsService) notifyBorrower(ctx context.Context, actorID string, debt model.Debt, kind string, title string, message string) {
	if debt.Kind != model.DebtKindEmployee || debt.EmployeeUserID == nil {
		return
	}
	s.notify(ctx, []string{strings.TrimSpace(*debt.EmployeeUserID)}, actorID, debt.ID, kind, title, message)
}

// notifyManagers tells everyone who can act on kasbon (hris:debt:manage).
func (s *DebtsService) notifyManagers(ctx context.Context, actorID string, debt model.Debt, kind string, title string, message string) {
	if s.recipients == nil {
		return
	}
	userIDs, err := s.recipients.ListUserIDsByPermission(ctx, debtPermManage)
	if err != nil {
		slog.WarnContext(ctx, "list kasbon notification recipients", "error", err)
		return
	}
	s.notify(ctx, userIDs, actorID, debt.ID, kind, title, message)
}

func (s *DebtsService) notify(ctx context.Context, userIDs []string, actorID string, debtID string, kind string, title string, message string) {
	if s.notifier == nil {
		return
	}
	referenceType := "debt"
	params := make([]notificationsrepo.CreateParams, 0, len(userIDs))
	for _, userID := range userIDs {
		if userID == "" || userID == actorID {
			continue
		}
		id := debtID
		params = append(params, notificationsrepo.CreateParams{
			UserID: userID, Type: kind, Title: title, Message: message, ReferenceType: &referenceType, ReferenceID: &id,
		})
	}
	if len(params) == 0 {
		return
	}
	if err := s.notifier.CreateMany(ctx, params); err != nil {
		slog.WarnContext(ctx, "send kasbon notification", "type", kind, "error", err)
	}
}

func withReason(notes string) string {
	if notes = strings.TrimSpace(notes); notes != "" {
		return ": " + notes
	}
	return "."
}

func trimmedDate(value *string) *string {
	if value == nil {
		return nil
	}
	trimmed := strings.TrimSpace(*value)
	if trimmed == "" {
		return nil
	}
	return &trimmed
}

func mapDebtError(err error) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, hrisrepo.ErrDebtNotFound):
		return ErrDebtNotFound
	case errors.Is(err, hrisrepo.ErrDebtInstallmentNotFound):
		return ErrDebtInstallmentNotFound
	}
	return err
}
