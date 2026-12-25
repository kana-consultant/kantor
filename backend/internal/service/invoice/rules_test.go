package invoice

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"

	invoicedto "github.com/kana-consultant/kantor/backend/internal/dto/invoice"
	invoicerepo "github.com/kana-consultant/kantor/backend/internal/repository/invoice"
)

func ptr(value string) *string { return &value }

func issuedRow() invoicerepo.Row {
	return invoicerepo.Row{
		Status: invoicedto.StatusIssued, Title: "Pembuatan website", PartyName: "PT Klien Contoh",
		InvoiceNumber: ptr("001/INV/DEMO/XII/2026"), IssueDate: ptr("2026-12-01"), DueDate: ptr("2026-12-15"),
		Currency: "IDR", Subtotal: 10_000_000, TaxRateBP: 1100, TaxAmount: 1_100_000, Total: 11_100_000,
		Items:       []invoicedto.Item{{Description: "Termin 1", Quantity: 1, UnitPrice: 10_000_000}},
		PaymentBank: "Bank Contoh", PaymentAccountNumber: "000111222", PaymentAccountName: "PT Contoh Demo",
	}
}

func TestComputeTotals(t *testing.T) {
	got, err := computeTotals([]invoicedto.Item{{Quantity: 3, UnitPrice: 333_333}, {Quantity: 1, UnitPrice: 5}}, 1100)
	if err != nil {
		t.Fatal(err)
	}
	// 1,000,004 x 11% = 110,000.44
	if want := (totals{Subtotal: 1_000_004, Tax: 110_000, Total: 1_110_004}); got != want {
		t.Errorf("got %+v, want %+v", got, want)
	}
	if got, _ := computeTotals([]invoicedto.Item{{Quantity: 1, UnitPrice: 5}}, 1000); got.Tax != 1 {
		t.Errorf("half a unit must round up, got tax %d", got.Tax)
	}
	if got, err := computeTotals(nil, 1100); err != nil || got.Total != 0 {
		t.Errorf("an empty invoice totals 0, got %+v, %v", got, err)
	}
	// The largest values the request allows must be refused, not overflow.
	huge := make([]invoicedto.Item, 50)
	for index := range huge {
		huge[index] = invoicedto.Item{Quantity: 100_000, UnitPrice: 1_000_000_000_000}
	}
	if _, err := computeTotals(huge, 10_000); err == nil {
		t.Error("an amount this large must be refused")
	}
}

func TestStateOf(t *testing.T) {
	for name, test := range map[string]struct {
		change func(*invoicerepo.Row)
		today  string
		want   string
	}{
		"not due":           {func(*invoicerepo.Row) {}, "2026-12-14", invoicedto.StatusIssued},
		"due today":         {func(*invoicerepo.Row) {}, "2026-12-15", invoicedto.StatusIssued},
		"late":              {func(*invoicerepo.Row) {}, "2026-12-16", invoicedto.StateOverdue},
		"partly paid":       {func(row *invoicerepo.Row) { row.PaidAmount = 1 }, "2026-12-15", invoicedto.StatePartial},
		"partly paid, late": {func(row *invoicerepo.Row) { row.PaidAmount = 1 }, "2026-12-16", invoicedto.StateOverdue},
		"paid late":         {func(row *invoicerepo.Row) { row.Status = invoicedto.StatusPaid }, "2027-01-01", invoicedto.StatusPaid},
		"cancelled":         {func(row *invoicerepo.Row) { row.Status = invoicedto.StatusCancelled }, "2027-01-01", invoicedto.StatusCancelled},
		"draft with date":   {func(row *invoicerepo.Row) { row.Status = invoicedto.StatusDraft }, "2027-01-01", invoicedto.StatusDraft},
	} {
		row := issuedRow()
		test.change(&row)
		if got := stateOf(row, test.today); got != test.want {
			t.Errorf("%s: got %q, want %q", name, got, test.want)
		}
	}
}

func TestActionsFor(t *testing.T) {
	row := issuedRow()
	for name, test := range map[string]struct {
		status   string
		payments int
		want     invoicedto.Actions
	}{
		"draft":            {invoicedto.StatusDraft, 0, invoicedto.Actions{Edit: true, Issue: true, Delete: true}},
		"issued":           {invoicedto.StatusIssued, 0, invoicedto.Actions{Edit: true, Cancel: true, Pay: true, Send: true}},
		"issued with paid": {invoicedto.StatusIssued, 1, invoicedto.Actions{Pay: true, Send: true}},
		"paid":             {invoicedto.StatusPaid, 2, invoicedto.Actions{Send: true}},
		"cancelled":        {invoicedto.StatusCancelled, 0, invoicedto.Actions{}},
	} {
		row.Status, row.PaymentCount = test.status, test.payments
		if got := actionsFor(row); got != test.want {
			t.Errorf("%s: got %+v, want %+v", name, got, test.want)
		}
	}
}

func TestMissingForIssue(t *testing.T) {
	issuer := invoicedto.Contact{Name: "PT Contoh Demo", Address: "Jl. Contoh 1"}
	if missing := missingForIssue(issuedRow(), issuer); len(missing) != 0 {
		t.Errorf("a complete invoice misses nothing, got %v", missing)
	}
	row := issuedRow()
	row.Total, row.PaymentAccountName = 0, ""
	if missing := missingForIssue(row, invoicedto.Contact{Name: "PT Contoh Demo"}); len(missing) != 3 {
		t.Errorf("want the company address, an item and the account, got %v", missing)
	}
}

func TestCheckPayment(t *testing.T) {
	row := issuedRow()
	row.PaidAmount = 11_000_000
	const today = "2026-12-20"
	if err := checkPayment(row, invoicedto.PaymentRequest{PaidOn: today, Amount: 100_000}, today); err != nil {
		t.Errorf("the exact rest must be accepted: %v", err)
	}
	var rule *RuleError
	if err := checkPayment(row, invoicedto.PaymentRequest{PaidOn: today, Amount: 100_001}, today); !errors.As(err, &rule) || rule.Fields["amount"] == "" {
		t.Errorf("more than is owed must be refused on amount, got %v", err)
	}
	if err := checkPayment(row, invoicedto.PaymentRequest{PaidOn: "2026-12-21", Amount: 1}, today); !errors.As(err, &rule) || rule.Fields["paid_on"] == "" {
		t.Errorf("a future payment must be refused, got %v", err)
	}
	for _, status := range []string{invoicedto.StatusDraft, invoicedto.StatusPaid, invoicedto.StatusCancelled} {
		row.Status = status
		if err := checkPayment(row, invoicedto.PaymentRequest{PaidOn: today, Amount: 1}, today); !errors.As(err, &rule) || !rule.Conflict {
			t.Errorf("a %s invoice must not take payments, got %v", status, err)
		}
	}
}

func TestFormatMoney(t *testing.T) {
	for _, test := range []struct {
		currency string
		amount   int64
		want     string
	}{{"IDR", 0, "Rp 0"}, {"IDR", 999, "Rp 999"}, {"IDR", 1_250_000, "Rp 1.250.000"}, {"USD", 12_500, "USD 12.500"}} {
		if got := FormatMoney(test.currency, test.amount); got != test.want {
			t.Errorf("FormatMoney(%s, %d) = %q, want %q", test.currency, test.amount, got, test.want)
		}
	}
	for basisPoints, want := range map[int]string{1100: "11%", 1150: "11,5%", 25: "0,25%"} {
		if got := formatPercent(basisPoints); got != want {
			t.Errorf("formatPercent(%d) = %q, want %q", basisPoints, got, want)
		}
	}
}

func TestBuildPrefill(t *testing.T) {
	var fields map[string]any
	if err := json.Unmarshal([]byte(`{
		"proyek_nama": " Website Klien ", "mata_uang": "USD", "termin_bayar_hari": 30,
		"ketentuan_pajak": "belum termasuk PPN / exclusive of VAT",
		"milestone": [
			{"nama": "Desain", "nilai": 2500, "target_tanggal": "2026-12-01"},
			{"nama": "Rilis", "nilai": "7500"},
			{"nama": "", "nilai": 1}, "rusak"
		]
	}`), &fields); err != nil {
		t.Fatal(err)
	}
	got := buildPrefill(invoicerepo.SOW{ID: "sow", PartyID: "party", Title: "SOW", Fields: fields}, map[string]string{"Desain": "001/INV"})
	if got.Title != "Website Klien" || got.Currency != "USD" || got.DueDays != 30 || got.TaxNote != "belum termasuk PPN" {
		t.Errorf("unexpected prefill %+v", got)
	}
	if len(got.Milestones) != 2 {
		t.Fatalf("want the two named milestones, got %+v", got.Milestones)
	}
	if first := got.Milestones[0]; first.Amount != 2500 || first.BilledOn == nil || *first.BilledOn != "001/INV" {
		t.Errorf("the first milestone is billed already, got %+v", first)
	}
	if second := got.Milestones[1]; second.Amount != 7500 || second.BilledOn != nil {
		t.Errorf("the second milestone is open, got %+v", second)
	}

	empty := buildPrefill(invoicerepo.SOW{Title: "SOW kosong"}, nil)
	if empty.Title != "SOW kosong" || empty.Currency != "IDR" || empty.DueDays != defaultDueDays || empty.Milestones == nil {
		t.Errorf("an empty SOW falls back to defaults, got %+v", empty)
	}
}

func TestReminderText(t *testing.T) {
	late, today, tomorrow := issuedRow(), issuedRow(), issuedRow()
	today.DueDate, tomorrow.DueDate = ptr("2026-12-18"), ptr("2026-12-19")
	late.PaidAmount = 100_000
	title, message := reminderText([]invoicerepo.Row{late, today, tomorrow}, "2026-12-18")
	if title != "3 invoice perlu ditagih" {
		t.Errorf("title %q", title)
	}
	for _, want := range []string{"Rp 11.000.000, lewat 3 hari", "jatuh tempo hari ini", "jatuh tempo besok"} {
		if !strings.Contains(message, want) {
			t.Errorf("message misses %q: %s", want, message)
		}
	}
	many := make([]invoicerepo.Row, reminderNamesMax+2)
	for index := range many {
		many[index] = issuedRow()
	}
	if _, message := reminderText(many, "2026-12-18"); !strings.Contains(message, "dan 2 lainnya") {
		t.Errorf("a long list must be cut: %s", message)
	}
}

func TestRenderPDF(t *testing.T) {
	issuer := invoicedto.Contact{Name: "PT Contoh Demo", Address: "Jl. Contoh No. 1\nJakarta", Email: "demo@example.com"}
	billTo := invoicedto.Contact{Name: "PT Klien Contoh", Address: "Jl. Klien No. 2", ContactName: "Ibu Contoh", Email: "klien@example.com"}
	long := issuedRow()
	long.SOWNumber = ptr("004/SOW/DEMO/XI/2026")
	long.PaidAmount = 1_000_000
	long.Notes = strings.Repeat("Catatan panjang untuk klien. ", 30)
	for range 45 {
		long.Items = append(long.Items, invoicedto.Item{Description: strings.Repeat("Pekerjaan tambahan – “desain” ", 6), Quantity: 1000, UnitPrice: 1_000_000_000})
	}
	draft := issuedRow()
	draft.Status, draft.InvoiceNumber, draft.IssueDate, draft.DueDate = invoicedto.StatusDraft, nil, nil, nil
	draft.Items, draft.PaymentAccountNumber = nil, ""
	paid := issuedRow()
	paid.Status, paid.PaidAmount = invoicedto.StatusPaid, paid.Total

	for name, row := range map[string]invoicerepo.Row{"issued": issuedRow(), "long": long, "draft": draft, "paid": paid} {
		// A logo that cannot be read is left out, not fatal.
		data, err := renderPDF(row, billTo, issuer, []byte("not a png"))
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if !bytes.HasPrefix(data, []byte("%PDF-")) {
			t.Errorf("%s: not a PDF", name)
		}
		if dir := os.Getenv("KANTOR_TEST_PDF_DIR"); dir != "" {
			if err := os.WriteFile(dir+"/invoice-"+name+".pdf", data, 0o600); err != nil {
				t.Fatal(err)
			}
		}
	}
}
