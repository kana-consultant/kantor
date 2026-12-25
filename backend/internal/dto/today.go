package dto

import "time"

// Kinds of work waiting for a decision, in the order the page shows them.
const (
	ApprovalReimbursementReview  = "reimbursement_review"
	ApprovalReimbursementPayment = "reimbursement_payment"
	ApprovalDebtReview           = "debt_review"
	ApprovalDebtDisburse         = "debt_disburse"
	ApprovalDebtRepayment        = "debt_repayment"
	ApprovalFinanceReview        = "finance_review"
	ApprovalBonusReview          = "bonus_review"
)

const (
	DeadlineProject      = "project"
	DeadlineInvoice      = "invoice"
	DeadlineSubscription = "subscription"
)

// Today is everything that waits for the caller. A section the caller has no
// permission for is null; an empty one means nothing is waiting.
type Today struct {
	// Date is the calendar day in the office timezone.
	Date      string          `json:"date"`
	Tasks     *TodayTasks     `json:"tasks"`
	Approvals []TodayApproval `json:"approvals"`
	// CanApprove: the caller decides on something, even when nothing waits.
	CanApprove bool            `json:"can_approve"`
	Leads      *TodayLeads     `json:"leads"`
	Deadlines  []TodayDeadline `json:"deadlines"`
}

type TodayTasks struct {
	Overdue []TodayTask `json:"overdue"`
	// DueToday also holds tasks that are planned to start today.
	DueToday []TodayTask `json:"due_today"`
	// Upcoming is due within the next seven days.
	Upcoming    []TodayTask `json:"upcoming"`
	LaterCount  int         `json:"later_count"`
	NoDateCount int         `json:"no_date_count"`
}

type TodayTask struct {
	ID          string  `json:"id"`
	Title       string  `json:"title"`
	ProjectID   string  `json:"project_id"`
	ProjectName string  `json:"project_name"`
	ColumnName  string  `json:"column_name"`
	Priority    string  `json:"priority"`
	StartDate   *string `json:"start_date"`
	DueDate     *string `json:"due_date"`
}

// TodayApproval groups the items waiting for one kind of decision. Items holds
// the oldest few; Count is all of them.
type TodayApproval struct {
	Kind  string              `json:"kind"`
	Count int                 `json:"count"`
	Items []TodayApprovalItem `json:"items"`
}

type TodayApprovalItem struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	// Person is who it concerns or who asked for it.
	Person string `json:"person"`
	// Amount is null where it is not shown here (bonuses).
	Amount *int64    `json:"amount"`
	Since  time.Time `json:"since"`
	// EmployeeID is set for bonuses: they are reviewed on the employee's page.
	EmployeeID *string `json:"employee_id,omitempty"`
}

type TodayLeads struct {
	// IdleDays is the setting: how many quiet days make a lead need a follow-up.
	IdleDays int         `json:"idle_days"`
	Count    int         `json:"count"`
	Items    []TodayLead `json:"items"`
	// UnassignedCount: quiet leads nobody owns, for callers who can edit leads.
	UnassignedCount int `json:"unassigned_count"`
}

type TodayLead struct {
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	CompanyName *string `json:"company_name"`
	Status      string  `json:"status"`
	IdleDays    int     `json:"idle_days"`
}

type TodayDeadline struct {
	Kind  string `json:"kind"`
	ID    string `json:"id"`
	Title string `json:"title"`
	// Detail is the client for an invoice and the vendor for a subscription.
	Detail string `json:"detail"`
	Date   string `json:"date"`
	// DaysLeft is 0 today and negative once the date has passed.
	DaysLeft int `json:"days_left"`
}
