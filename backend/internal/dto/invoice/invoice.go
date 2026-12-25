// Package invoice holds the request and response types of client invoices.
package invoice

import (
	"time"

	"github.com/kana-consultant/kantor/backend/internal/model"
)

// Stored statuses.
const (
	StatusDraft     = "draft"
	StatusIssued    = "issued"
	StatusPaid      = "paid"
	StatusCancelled = "cancelled"
)

// States shown to people: an issued invoice is split by what was paid and by
// its due date.
const (
	StatePartial = "partial"
	StateOverdue = "overdue"
)

// Item is one billed line. Amounts are whole units of the invoice currency.
type Item struct {
	Description string `json:"description" validate:"required,max=500"`
	Quantity    int64  `json:"quantity" validate:"min=1,max=100000"`
	UnitPrice   int64  `json:"unit_price" validate:"min=0,max=1000000000000"`
	// Milestone names the SOW milestone this line bills, so it is not billed twice.
	Milestone string `json:"milestone,omitempty" validate:"max=500"`
}

type InvoiceRequest struct {
	PartyID       string  `json:"party_id" validate:"required,uuid"`
	SOWDocumentID *string `json:"sow_document_id" validate:"omitempty,uuid"`
	ProjectID     *string `json:"project_id" validate:"omitempty,uuid"`
	Title         string  `json:"title" validate:"required,max=200"`
	IssueDate     *string `json:"issue_date" validate:"omitempty,datetime=2006-01-02"`
	DueDate       *string `json:"due_date" validate:"omitempty,datetime=2006-01-02"`
	Currency      string  `json:"currency" validate:"required,oneof=IDR USD SGD"`
	Items         []Item  `json:"items" validate:"max=50,dive"`
	// TaxRateBP is the tax in hundredths of a percent: 1100 is 11%.
	TaxRateBP            int    `json:"tax_rate_bp" validate:"min=0,max=10000"`
	PaymentBank          string `json:"payment_bank" validate:"max=100"`
	PaymentAccountNumber string `json:"payment_account_number" validate:"max=50"`
	PaymentAccountName   string `json:"payment_account_name" validate:"max=200"`
	Notes                string `json:"notes" validate:"max=2000"`
}

type PaymentRequest struct {
	PaidOn string `json:"paid_on" validate:"required,datetime=2006-01-02"`
	Amount int64  `json:"amount" validate:"min=1"`
	Method string `json:"method" validate:"required,oneof=transfer cash withholding other"`
	Notes  string `json:"notes" validate:"max=1000"`
}

type SendRequest struct {
	Recipient         string `json:"recipient" validate:"required,max=254"`
	ExpectedRecipient string `json:"expected_recipient" validate:"max=254"`
}

// Contact is a name and address as printed on the invoice.
type Contact struct {
	Name        string `json:"name"`
	Address     string `json:"address"`
	ContactName string `json:"contact_name,omitempty"`
	Email       string `json:"email,omitempty"`
}

type Payment struct {
	ID             string    `json:"id"`
	PaidOn         string    `json:"paid_on"`
	Amount         int64     `json:"amount"`
	Method         string    `json:"method"`
	Notes          string    `json:"notes"`
	RecordedByName *string   `json:"recorded_by_name"`
	CreatedAt      time.Time `json:"created_at"`
}

// Invoice is the row shown in lists.
type Invoice struct {
	ID            string  `json:"id"`
	Status        string  `json:"status"`
	State         string  `json:"state"`
	Title         string  `json:"title"`
	InvoiceNumber *string `json:"invoice_number"`
	PartyID       string  `json:"party_id"`
	PartyName     string  `json:"party_name"`
	SOWDocumentID *string `json:"sow_document_id"`
	SOWNumber     *string `json:"sow_number"`
	SOWTitle      *string `json:"sow_title"`
	ProjectID     *string `json:"project_id"`
	ProjectName   *string `json:"project_name"`
	IssueDate     *string `json:"issue_date"`
	DueDate       *string `json:"due_date"`
	// DaysLeft counts to the due date while money is still owed.
	DaysLeft          *int       `json:"days_left"`
	Currency          string     `json:"currency"`
	Total             int64      `json:"total"`
	PaidAmount        int64      `json:"paid_amount"`
	OutstandingAmount int64      `json:"outstanding_amount"`
	LastSentAt        *time.Time `json:"last_sent_at"`
	CreatedAt         time.Time  `json:"created_at"`
	UpdatedAt         time.Time  `json:"updated_at"`
}

// Actions tells what can be done with the invoice in its current state; the
// caller still needs the permission for it.
type Actions struct {
	Edit   bool `json:"edit"`
	Issue  bool `json:"issue"`
	Delete bool `json:"delete"`
	Cancel bool `json:"cancel"`
	Pay    bool `json:"pay"`
	Send   bool `json:"send"`
}

type Detail struct {
	Invoice
	Items                []Item     `json:"items"`
	TaxRateBP            int        `json:"tax_rate_bp"`
	Subtotal             int64      `json:"subtotal"`
	TaxAmount            int64      `json:"tax_amount"`
	PaymentBank          string     `json:"payment_bank"`
	PaymentAccountNumber string     `json:"payment_account_number"`
	PaymentAccountName   string     `json:"payment_account_name"`
	Notes                string     `json:"notes"`
	BillTo               Contact    `json:"bill_to"`
	Payments             []Payment  `json:"payments"`
	IssuedAt             *time.Time `json:"issued_at"`
	PaidAt               *time.Time `json:"paid_at"`
	Actions              Actions    `json:"actions"`
	// Missing lists what must be filled in before the invoice can be issued.
	Missing []string `json:"missing"`
	// DefaultRecipient is the client's stored e-mail address.
	DefaultRecipient string                `json:"default_recipient"`
	MailReady        bool                  `json:"document_mail_ready"`
	Deliveries       []model.EmailDelivery `json:"deliveries"`
}

// CurrencySummary totals the invoices of one currency.
type CurrencySummary struct {
	Currency         string `json:"currency"`
	Outstanding      int64  `json:"outstanding"`
	OutstandingCount int    `json:"outstanding_count"`
	Overdue          int64  `json:"overdue"`
	OverdueCount     int    `json:"overdue_count"`
	// ReceivedThisMonth sums the payments dated this month.
	ReceivedThisMonth int64 `json:"received_this_month"`
}

type Summary struct {
	DraftCount int               `json:"draft_count"`
	Currencies []CurrencySummary `json:"currencies"`
}

type ClientOption struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Email string `json:"email"`
}

type SOWOption struct {
	ID        string  `json:"id"`
	Title     string  `json:"title"`
	DocNumber *string `json:"doc_number"`
	PartyID   string  `json:"party_id"`
	PartyName string  `json:"party_name"`
}

type ProjectOption struct {
	ID            string  `json:"id"`
	Name          string  `json:"name"`
	SOWDocumentID *string `json:"sow_document_id"`
}

// Options fills the invoice form. SOWs stay empty without
// operational:legal_document:view.
type Options struct {
	Clients  []ClientOption  `json:"clients"`
	SOWs     []SOWOption     `json:"sows"`
	Projects []ProjectOption `json:"projects"`
	// Defaults come from the most recent invoice.
	TaxRateBP            int    `json:"tax_rate_bp"`
	PaymentBank          string `json:"payment_bank"`
	PaymentAccountNumber string `json:"payment_account_number"`
	PaymentAccountName   string `json:"payment_account_name"`
}

type SOWMilestone struct {
	Name       string `json:"name"`
	Amount     int64  `json:"amount"`
	TargetDate string `json:"target_date"`
	// BilledOn is the invoice that already bills it (number, or title of a draft).
	BilledOn *string `json:"billed_on"`
}

// SOWPrefill is what a SOW says about billing.
type SOWPrefill struct {
	SOWDocumentID string         `json:"sow_document_id"`
	PartyID       string         `json:"party_id"`
	ProjectID     *string        `json:"project_id"`
	Title         string         `json:"title"`
	Currency      string         `json:"currency"`
	DueDays       int            `json:"due_days"`
	TaxNote       string         `json:"tax_note"`
	Milestones    []SOWMilestone `json:"milestones"`
}
