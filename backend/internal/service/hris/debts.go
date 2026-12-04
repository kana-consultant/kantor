package hris

import (
	"context"
	"errors"
	"strings"
	"time"

	hrisdto "github.com/kana-consultant/kantor/backend/internal/dto/hris"
	"github.com/kana-consultant/kantor/backend/internal/model"
	"github.com/kana-consultant/kantor/backend/internal/rbac"
	hrisrepo "github.com/kana-consultant/kantor/backend/internal/repository/hris"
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
	Summary(ctx context.Context, ownerUserID string) (model.DebtSummary, error)
	WithTx(ctx context.Context, fn func(ctx context.Context) error) error
}

type debtsEmployeesRepository interface {
	GetEmployeeByID(ctx context.Context, employeeID string) (model.Employee, error)
	GetEmployeeByUserID(ctx context.Context, userID string) (model.Employee, error)
}

type DebtsService struct {
	repo      debtsRepository
	employees debtsEmployeesRepository
	now       func() time.Time
}

func NewDebtsService(repo debtsRepository, employees debtsEmployeesRepository) *DebtsService {
	return &DebtsService{repo: repo, employees: employees, now: time.Now}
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
	return hrisdto.DebtDetail{Debt: debt, Installments: installments, Actions: actionsFor(debt, access)}, nil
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
	return s.Get(ctx, id, actorID, perms)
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
	return s.transition(ctx, id, access, perms, func(ctx context.Context, debt model.Debt) error {
		if !actionsFor(debt, access).Review {
			return ErrDebtInvalidState
		}
		return s.repo.Review(ctx, id, request.Decision, actorID, strings.TrimSpace(request.Notes))
	})
}

func (s *DebtsService) Disburse(ctx context.Context, id string, request hrisdto.DisburseDebtRequest, actorID string, perms *rbac.CachedPermissions) (hrisdto.DebtDetail, error) {
	access := accessOf(actorID, perms)
	return s.transition(ctx, id, access, perms, func(ctx context.Context, debt model.Debt) error {
		if !actionsFor(debt, access).Disburse {
			return ErrDebtInvalidState
		}
		if err := s.notInFuture(request.DisbursedOn, "disbursed_on"); err != nil {
			return err
		}
		return s.repo.Disburse(ctx, id, request.DisbursedOn, actorID, strings.TrimSpace(request.Notes))
	})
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
		if err := s.notInFuture(request.PaidOn, "paid_on"); err != nil {
			return err
		}
		if debt.DisbursedOn != nil && request.PaidOn < *debt.DisbursedOn {
			return &DebtValidationError{Field: "paid_on", Message: "tanggal bayar tidak boleh sebelum tanggal pencairan (" + *debt.DisbursedOn + ")"}
		}
		var err error
		installmentID, err = s.repo.CreateInstallment(ctx, id, hrisrepo.InstallmentParams{
			PaidOn:     request.PaidOn,
			Amount:     request.Amount,
			Method:     request.Method,
			Notes:      strings.TrimSpace(request.Notes),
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
	return detail, installmentID, err
}

func (s *DebtsService) AddInstallmentAttachments(ctx context.Context, id string, installmentID string, paths []string, actorID string, perms *rbac.CachedPermissions) (hrisdto.DebtDetail, error) {
	access := accessOf(actorID, perms)
	return s.transition(ctx, id, access, perms, func(ctx context.Context, debt model.Debt) error {
		if !actionsFor(debt, access).ManageInstallment {
			return ErrDebtInvalidState
		}
		installment, err := s.repo.GetInstallment(ctx, id, installmentID)
		if err != nil {
			return err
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
		if !actionsFor(debt, access).ManageInstallment {
			return ErrDebtInvalidState
		}
		installment, err := s.repo.GetInstallment(ctx, id, installmentID)
		if err != nil {
			return err
		}
		if err := s.repo.DeleteInstallment(ctx, id, installmentID); err != nil {
			return err
		}
		files = installment.Attachments
		if debt.Status == model.DebtStatusPaidOff {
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
