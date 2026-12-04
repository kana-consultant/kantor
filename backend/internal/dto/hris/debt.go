package hris

import "github.com/kana-consultant/kantor/backend/internal/model"

// CreateDebtRequest: kind employee needs employee_id when an HR/Admin files
// it (an employee filing their own kasbon may leave it empty); kind external
// needs counterparty_name and received_on (when the company got the money).
type CreateDebtRequest struct {
	Kind                string  `json:"kind" validate:"required,oneof=employee external"`
	EmployeeID          string  `json:"employee_id" validate:"omitempty,uuid"`
	CounterpartyName    string  `json:"counterparty_name" validate:"max=200"`
	CounterpartyContact string  `json:"counterparty_contact" validate:"max=200"`
	Title               string  `json:"title" validate:"required,min=2,max=200"`
	PrincipalAmount     int64   `json:"principal_amount" validate:"required,min=1,max=1000000000000"`
	PlannedInstallments *int    `json:"planned_installments" validate:"omitempty,min=1,max=120"`
	DueDate             *string `json:"due_date" validate:"omitempty,datetime=2006-01-02"`
	ReceivedOn          *string `json:"received_on" validate:"omitempty,datetime=2006-01-02"`
	Notes               string  `json:"notes" validate:"max=2000"`
}

type UpdateDebtRequest struct {
	CounterpartyName    string  `json:"counterparty_name" validate:"max=200"`
	CounterpartyContact string  `json:"counterparty_contact" validate:"max=200"`
	Title               string  `json:"title" validate:"required,min=2,max=200"`
	PrincipalAmount     int64   `json:"principal_amount" validate:"required,min=1,max=1000000000000"`
	PlannedInstallments *int    `json:"planned_installments" validate:"omitempty,min=1,max=120"`
	DueDate             *string `json:"due_date" validate:"omitempty,datetime=2006-01-02"`
	ReceivedOn          *string `json:"received_on" validate:"omitempty,datetime=2006-01-02"`
	Notes               string  `json:"notes" validate:"max=2000"`
}

type ReviewDebtRequest struct {
	Decision string `json:"decision" validate:"required,oneof=approved rejected"`
	Notes    string `json:"notes" validate:"max=2000"`
}

type DisburseDebtRequest struct {
	DisbursedOn string `json:"disbursed_on" validate:"required,datetime=2006-01-02"`
	Notes       string `json:"notes" validate:"max=2000"`
}

type CreateDebtInstallmentRequest struct {
	PaidOn string `json:"paid_on" validate:"required,datetime=2006-01-02"`
	Amount int64  `json:"amount" validate:"required,min=1,max=1000000000000"`
	Method string `json:"method" validate:"required,oneof=transfer payroll cash other"`
	Notes  string `json:"notes" validate:"max=2000"`
}

// ReviewDebtInstallmentRequest confirms or rejects an employee's repayment
// proof; a rejection needs notes so the employee knows why.
type ReviewDebtInstallmentRequest struct {
	Decision string `json:"decision" validate:"required,oneof=confirmed rejected"`
	Notes    string `json:"notes" validate:"max=2000"`
}

type ListDebtsQuery struct {
	Page       int    `validate:"omitempty,min=1"`
	PerPage    int    `validate:"omitempty,min=1,max=100"`
	Kind       string `validate:"omitempty,oneof=employee external"`
	Status     string `validate:"omitempty,oneof=submitted approved rejected cancelled active paid_off"`
	EmployeeID string `validate:"omitempty,uuid"`
	Search     string `validate:"max=200"`
}

// DebtDetail is a debt with its installments and what the caller may do.
type DebtDetail struct {
	model.Debt
	Installments []DebtInstallmentView `json:"installments"`
	Actions      DebtActions           `json:"actions"`
}

// DebtInstallmentView is an installment with what the caller may do with it.
type DebtInstallmentView struct {
	model.DebtInstallment
	Actions DebtInstallmentActions `json:"actions"`
}

type DebtInstallmentActions struct {
	Review         bool `json:"review"`
	Withdraw       bool `json:"withdraw"`
	AddAttachments bool `json:"add_attachments"`
	Delete         bool `json:"delete"`
}

// DebtActions tells the UI which buttons to show; the API checks the same
// rules again.
type DebtActions struct {
	Edit              bool `json:"edit"`
	Delete            bool `json:"delete"`
	Cancel            bool `json:"cancel"`
	Review            bool `json:"review"`
	Disburse          bool `json:"disburse"`
	AddAttachments    bool `json:"add_attachments"`
	RecordInstallment bool `json:"record_installment"`
	ManageInstallment bool `json:"manage_installments"`
	SubmitRepayment   bool `json:"submit_repayment"`
}
