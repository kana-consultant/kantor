package model

import "time"

// Debt kinds: an employee owes the company (kasbon), or the company owes an
// outside party.
const (
	DebtKindEmployee = "employee"
	DebtKindExternal = "external"
)

const (
	DebtStatusSubmitted = "submitted"
	DebtStatusApproved  = "approved"
	DebtStatusRejected  = "rejected"
	DebtStatusCancelled = "cancelled"
	DebtStatusActive    = "active"
	DebtStatusPaidOff   = "paid_off"
)

// Installment statuses: an employee's own repayment proof waits (pending)
// until HR confirms it; only confirmed installments count.
const (
	DebtInstallmentPending   = "pending"
	DebtInstallmentConfirmed = "confirmed"
	DebtInstallmentRejected  = "rejected"
)

// Installment methods: payroll is a deduction from the employee's salary,
// recorded by hand (the payslip is not changed).
var DebtInstallmentMethods = []string{"transfer", "payroll", "cash", "other"}

// Debt is one loan. Dates are YYYY-MM-DD. PaidAmount, OutstandingAmount and
// InstallmentCount count confirmed installments only; PendingAmount and
// PendingInstallmentCount are repayment proofs waiting for HR.
type Debt struct {
	ID                  string     `json:"id"`
	Kind                string     `json:"kind"`
	EmployeeID          *string    `json:"employee_id"`
	EmployeeName        string     `json:"employee_name"`
	EmployeeUserID      *string    `json:"-"`
	CounterpartyName    string     `json:"counterparty_name"`
	CounterpartyContact string     `json:"counterparty_contact"`
	Title               string     `json:"title"`
	PrincipalAmount     int64      `json:"principal_amount"`
	PaidAmount          int64      `json:"paid_amount"`
	OutstandingAmount   int64      `json:"outstanding_amount"`
	PlannedInstallments *int       `json:"planned_installments"`
	InstallmentCount    int        `json:"installment_count"`
	PendingAmount       int64      `json:"pending_amount"`
	PendingCount        int        `json:"pending_installment_count"`
	LastPaidOn          *string    `json:"last_paid_on"`
	DueDate             *string    `json:"due_date"`
	Notes               string     `json:"notes"`
	Status              string     `json:"status"`
	RequestedBy         *string    `json:"requested_by"`
	RequestedByName     string     `json:"requested_by_name"`
	ReviewedBy          *string    `json:"reviewed_by"`
	ReviewedByName      string     `json:"reviewed_by_name"`
	ReviewedAt          *time.Time `json:"reviewed_at"`
	ReviewNotes         string     `json:"review_notes"`
	DisbursedOn         *string    `json:"disbursed_on"`
	DisbursementNotes   string     `json:"disbursement_notes"`
	Attachments         []string   `json:"attachments"`
	PaidOffAt           *time.Time `json:"paid_off_at"`
	CreatedAt           time.Time  `json:"created_at"`
	UpdatedAt           time.Time  `json:"updated_at"`
}

type DebtInstallment struct {
	ID              string     `json:"id"`
	DebtID          string     `json:"debt_id"`
	PaidOn          string     `json:"paid_on"`
	Amount          int64      `json:"amount"`
	Method          string     `json:"method"`
	Notes           string     `json:"notes"`
	Attachments     []string   `json:"attachments"`
	Status          string     `json:"status"`
	RecordedBy      *string    `json:"recorded_by"`
	RecordedByName  string     `json:"recorded_by_name"`
	SubmittedBy     *string    `json:"submitted_by"`
	SubmittedByName string     `json:"submitted_by_name"`
	ReviewedBy      *string    `json:"reviewed_by"`
	ReviewedByName  string     `json:"reviewed_by_name"`
	ReviewedAt      *time.Time `json:"reviewed_at"`
	ReviewNotes     string     `json:"review_notes"`
	CreatedAt       time.Time  `json:"created_at"`
}

// DebtSummary: Self is true when the totals only cover the caller's own
// kasbon (no hris:debt:view_all).
type DebtSummary struct {
	Self                bool  `json:"self"`
	EmployeeOutstanding int64 `json:"employee_outstanding"`
	EmployeeActive      int   `json:"employee_active"`
	PendingRequests     int   `json:"pending_requests"`
	ApprovedUnpaid      int   `json:"approved_unpaid"`
	ExternalOutstanding int64 `json:"external_outstanding"`
	ExternalActive      int   `json:"external_active"`
	PendingRepayments   int   `json:"pending_repayments"`
}
