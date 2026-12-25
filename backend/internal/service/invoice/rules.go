package invoice

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	invoicedto "github.com/kana-consultant/kantor/backend/internal/dto/invoice"
	invoicerepo "github.com/kana-consultant/kantor/backend/internal/repository/invoice"
)

// maxAmount keeps every sum far away from the int64 limit.
const maxAmount = 10_000_000_000_000

// RuleError is a refusal the user can act on. Conflict means the invoice is in
// the wrong state for it; otherwise the input is wrong.
type RuleError struct {
	Code     string
	Message  string
	Conflict bool
	Fields   map[string]string
}

func (e *RuleError) Error() string { return e.Message }

func invalid(field string, message string) *RuleError {
	return &RuleError{Code: "VALIDATION_ERROR", Message: message, Fields: map[string]string{field: message}}
}

func conflict(message string) *RuleError {
	return &RuleError{Code: "INVOICE_STATUS", Message: message, Conflict: true}
}

type totals struct{ Subtotal, Tax, Total int64 }

// computeTotals adds up the lines; tax is rounded to the nearest whole unit.
func computeTotals(items []invoicedto.Item, taxRateBP int) (totals, error) {
	var sum totals
	for _, item := range items {
		line := item.Quantity * item.UnitPrice
		if line > maxAmount || sum.Subtotal+line > maxAmount {
			return totals{}, invalid("items", "Nilai invoice terlalu besar")
		}
		sum.Subtotal += line
	}
	sum.Tax = (sum.Subtotal*int64(taxRateBP) + 5000) / 10000
	sum.Total = sum.Subtotal + sum.Tax
	return sum, nil
}

// stateOf splits an issued invoice by its due date and what was paid. Late
// wins over partly paid: that is the one to chase.
func stateOf(row invoicerepo.Row, today string) string {
	if row.Status != invoicedto.StatusIssued {
		return row.Status
	}
	if row.DueDate != nil && *row.DueDate < today {
		return invoicedto.StateOverdue
	}
	if row.PaidAmount > 0 {
		return invoicedto.StatePartial
	}
	return invoicedto.StatusIssued
}

func daysBetween(from string, to string) int {
	start, errStart := time.Parse(time.DateOnly, from)
	end, errEnd := time.Parse(time.DateOnly, to)
	if errStart != nil || errEnd != nil {
		return 0
	}
	return int(end.Sub(start).Hours() / 24)
}

func actionsFor(row invoicerepo.Row) invoicedto.Actions {
	issued := row.Status == invoicedto.StatusIssued
	unpaid := row.PaymentCount == 0
	return invoicedto.Actions{
		Edit:   row.Status == invoicedto.StatusDraft || (issued && unpaid),
		Issue:  row.Status == invoicedto.StatusDraft,
		Delete: row.Status == invoicedto.StatusDraft,
		Cancel: issued && unpaid,
		Pay:    issued,
		Send:   issued || row.Status == invoicedto.StatusPaid,
	}
}

// missingForIssue names what an invoice lacks before a client can pay it.
func missingForIssue(row invoicerepo.Row, issuer invoicedto.Contact) []string {
	missing := []string{}
	if strings.TrimSpace(issuer.Name) == "" || strings.TrimSpace(issuer.Address) == "" {
		missing = append(missing, "nama dan alamat perusahaan (Admin > Pengaturan > Profil Perusahaan)")
	}
	if row.Total <= 0 {
		missing = append(missing, "minimal satu item dengan nilai")
	}
	if row.PaymentBank == "" || row.PaymentAccountNumber == "" || row.PaymentAccountName == "" {
		missing = append(missing, "rekening pembayaran")
	}
	return missing
}

// checkPayment refuses money that was not received yet or more than is owed.
func checkPayment(row invoicerepo.Row, payment invoicedto.PaymentRequest, today string) error {
	if row.Status != invoicedto.StatusIssued {
		return conflict("Pembayaran hanya bisa dicatat di invoice yang sudah terbit dan belum lunas")
	}
	if payment.PaidOn > today {
		return invalid("paid_on", "Tanggal bayar tidak boleh di masa depan")
	}
	if outstanding := row.Total - row.PaidAmount; payment.Amount > outstanding {
		return invalid("amount", fmt.Sprintf("Jumlahnya melebihi sisa tagihan, %s", FormatMoney(row.Currency, outstanding)))
	}
	return nil
}

// FormatMoney writes "Rp 1.250.000" or "USD 1.250".
func FormatMoney(currency string, amount int64) string {
	digits := strconv.FormatInt(amount, 10)
	var grouped strings.Builder
	for index, digit := range digits {
		if index > 0 && (len(digits)-index)%3 == 0 {
			grouped.WriteByte('.')
		}
		grouped.WriteRune(digit)
	}
	symbol := currency
	if currency == "IDR" {
		symbol = "Rp"
	}
	return symbol + " " + grouped.String()
}

// buildPrefill reads the billing terms out of the SOW form values.
func buildPrefill(sow invoicerepo.SOW, billed map[string]string) invoicedto.SOWPrefill {
	prefill := invoicedto.SOWPrefill{
		SOWDocumentID: sow.ID, PartyID: sow.PartyID, ProjectID: sow.ProjectID,
		Title: fieldText(sow.Fields, "proyek_nama"), Currency: fieldText(sow.Fields, "mata_uang"),
		DueDays: int(fieldNumber(sow.Fields, "termin_bayar_hari")), TaxNote: taxNote(fieldText(sow.Fields, "ketentuan_pajak")),
		Milestones: []invoicedto.SOWMilestone{},
	}
	if prefill.Title == "" {
		prefill.Title = sow.Title
	}
	if prefill.Currency == "" {
		prefill.Currency = "IDR"
	}
	if prefill.DueDays <= 0 {
		prefill.DueDays = defaultDueDays
	}
	rows, _ := sow.Fields["milestone"].([]any)
	for _, raw := range rows {
		values, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		name := fieldText(values, "nama")
		if name == "" {
			continue
		}
		milestone := invoicedto.SOWMilestone{Name: name, Amount: fieldNumber(values, "nilai"), TargetDate: fieldText(values, "target_tanggal")}
		if invoice, ok := billed[name]; ok {
			milestone.BilledOn = &invoice
		}
		prefill.Milestones = append(prefill.Milestones, milestone)
	}
	return prefill
}

// taxNote keeps the Indonesian half of "belum termasuk PPN / exclusive of VAT".
func taxNote(value string) string {
	note, _, _ := strings.Cut(value, "/")
	return strings.TrimSpace(note)
}

func fieldText(values map[string]any, key string) string {
	text, _ := values[key].(string)
	return strings.TrimSpace(text)
}

func fieldNumber(values map[string]any, key string) int64 {
	switch value := values[key].(type) {
	case float64:
		return int64(value)
	case json.Number:
		number, _ := value.Int64()
		return number
	case string:
		number, _ := strconv.ParseInt(strings.TrimSpace(value), 10, 64)
		return number
	}
	return 0
}
