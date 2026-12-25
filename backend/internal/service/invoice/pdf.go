package invoice

import (
	"bytes"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/jung-kurt/gofpdf"

	"github.com/kana-consultant/kantor/backend/internal/docgen"
	invoicedto "github.com/kana-consultant/kantor/backend/internal/dto/invoice"
	invoicerepo "github.com/kana-consultant/kantor/backend/internal/repository/invoice"
)

// Page geometry in millimetres (A4 portrait).
const (
	pageMargin   = 18.0
	contentWidth = 210 - 2*pageMargin
	lineHeight   = 5.0
	logoHeight   = 16.0
	logoMaxWidth = 50.0
)

var itemColumns = []struct {
	label string
	width float64
	align string
}{
	{"No", 10, "C"},
	{"Uraian", 82, "L"},
	{"Jml", 14, "R"},
	{"Harga satuan", 34, "R"},
	{"Total", 34, "R"},
}

type pdfDoc struct {
	*gofpdf.Fpdf
	// text converts to the PDF's cp1252; anything outside it prints as a dot.
	text func(string) string
}

func (d *pdfDoc) ink()   { d.SetTextColor(24, 28, 36) }
func (d *pdfDoc) muted() { d.SetTextColor(96, 104, 118) }

func (d *pdfDoc) font(style string, size float64) { d.SetFont("Arial", style, size) }

func longDate(value *string) string   { return formatDay(value, docgen.FormatDateID) }
func longDateEN(value *string) string { return formatDay(value, docgen.FormatDateEN) }

func formatDay(value *string, format func(time.Time) string) string {
	if value == nil {
		return "-"
	}
	day, err := time.Parse(time.DateOnly, *value)
	if err != nil {
		return *value
	}
	return format(day)
}

// renderPDF draws the invoice. A draft carries a DRAF mark, so a preview can
// never pass for a bill; a settled one says LUNAS.
func renderPDF(row invoicerepo.Row, billTo invoicedto.Contact, issuer invoicedto.Contact, logo []byte) ([]byte, error) {
	doc := &pdfDoc{Fpdf: gofpdf.New("P", "mm", "A4", "")}
	doc.text = doc.UnicodeTranslatorFromDescriptor("")
	doc.SetMargins(pageMargin, pageMargin, pageMargin)
	doc.SetAutoPageBreak(true, 20)
	number := "DRAF"
	if row.InvoiceNumber != nil {
		number = *row.InvoiceNumber
	}
	doc.SetTitle("Invoice "+number, true)
	doc.SetAuthor(issuer.Name, true)
	doc.AddPage()

	doc.header(number, issuer, logo)
	doc.parties(row, billTo)
	doc.items(row)
	doc.closing(row)
	doc.finishPages(number, row.Status)

	var out bytes.Buffer
	if err := doc.Output(&out); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

func (d *pdfDoc) header(number string, issuer invoicedto.Contact, logo []byte) {
	top := d.GetY()
	if len(logo) > 0 {
		info := d.RegisterImageOptionsReader("logo", gofpdf.ImageOptions{ImageType: "PNG"}, bytes.NewReader(logo))
		if d.Err() {
			// A logo this library cannot read must not block the invoice.
			d.ClearError()
		} else {
			width, height := info.Width()*logoHeight/info.Height(), logoHeight
			if width > logoMaxWidth {
				width, height = logoMaxWidth, info.Height()*logoMaxWidth/info.Width()
			}
			d.ImageOptions("logo", pageMargin, top, width, height, false, gofpdf.ImageOptions{ImageType: "PNG"}, 0, "")
			d.SetY(top + height + 3)
		}
	}
	d.ink()
	d.font("B", 11)
	d.MultiCell(contentWidth*0.55, lineHeight, d.text(issuer.Name), "", "L", false)
	d.font("", 9)
	d.muted()
	d.MultiCell(contentWidth*0.55, 4.4, d.text(issuer.Address), "", "L", false)
	if issuer.Email != "" {
		d.MultiCell(contentWidth*0.55, 4.4, d.text(issuer.Email), "", "L", false)
	}
	bottom := d.GetY()

	d.SetXY(pageMargin+contentWidth*0.55, top)
	d.ink()
	d.font("B", 22)
	d.CellFormat(contentWidth*0.45, 10, "INVOICE", "", 2, "R", false, 0, "")
	d.font("", 10)
	d.muted()
	d.CellFormat(contentWidth*0.45, 6, d.text(number), "", 1, "R", false, 0, "")

	d.SetY(max(bottom, d.GetY()) + 5)
	d.rule()
	d.Ln(5)
}

func (d *pdfDoc) rule() {
	d.SetDrawColor(214, 219, 227)
	d.SetLineWidth(0.3)
	d.Line(pageMargin, d.GetY(), pageMargin+contentWidth, d.GetY())
}

func (d *pdfDoc) parties(row invoicerepo.Row, billTo invoicedto.Contact) {
	top := d.GetY()
	left := contentWidth * 0.55
	d.font("", 9)
	d.muted()
	d.CellFormat(left, lineHeight, "Ditagihkan kepada", "", 1, "L", false, 0, "")
	d.ink()
	d.font("B", 10.5)
	d.MultiCell(left, lineHeight, d.text(billTo.Name), "", "L", false)
	d.font("", 9)
	d.muted()
	for _, line := range []string{billTo.Address, prefixed("u.p. ", billTo.ContactName), billTo.Email} {
		if strings.TrimSpace(line) != "" {
			d.MultiCell(left, 4.4, d.text(line), "", "L", false)
		}
	}
	bottom := d.GetY()

	d.SetY(top)
	facts := [][2]string{{"Tanggal", longDate(row.IssueDate)}, {"Jatuh tempo", longDate(row.DueDate)}}
	if row.SOWNumber != nil {
		facts = append(facts, [2]string{"No. SOW", *row.SOWNumber})
	}
	for _, fact := range facts {
		d.SetX(pageMargin + left + 6)
		d.font("", 9)
		d.muted()
		d.CellFormat(24, lineHeight, fact[0], "", 0, "L", false, 0, "")
		d.ink()
		d.CellFormat(contentWidth-left-30, lineHeight, d.text(fact[1]), "", 1, "R", false, 0, "")
	}
	d.SetY(max(bottom, d.GetY()) + 6)
	d.font("B", 10.5)
	d.ink()
	d.MultiCell(contentWidth, lineHeight, d.text(row.Title), "", "L", false)
	d.Ln(3)
}

func prefixed(prefix string, value string) string {
	if strings.TrimSpace(value) == "" {
		return ""
	}
	return prefix + value
}

func (d *pdfDoc) itemHeader() {
	d.SetFillColor(241, 244, 248)
	d.ink()
	d.font("B", 9)
	for _, column := range itemColumns {
		d.CellFormat(column.width, 7.5, column.label, "", 0, column.align, true, 0, "")
	}
	d.Ln(-1)
}

func (d *pdfDoc) items(row invoicerepo.Row) {
	d.itemHeader()
	_, pageHeight := d.GetPageSize()
	for index, item := range row.Items {
		d.font("", 9)
		lines := d.SplitLines([]byte(d.text(item.Description)), itemColumns[1].width-2)
		height := max(float64(len(lines))*lineHeight, lineHeight) + 3
		if d.GetY()+height > pageHeight-24 {
			d.AddPage()
			d.itemHeader()
			d.font("", 9)
		}
		top := d.GetY()
		values := []string{
			strconv.Itoa(index + 1), "", FormatMoney("", item.Quantity)[1:],
			FormatMoney(row.Currency, item.UnitPrice), FormatMoney(row.Currency, item.Quantity*item.UnitPrice),
		}
		d.ink()
		x := pageMargin
		for position, column := range itemColumns {
			d.SetXY(x, top+1.5)
			if position == 1 {
				for _, line := range lines {
					d.CellFormat(column.width, lineHeight, string(line), "", 2, column.align, false, 0, "")
				}
			} else {
				d.CellFormat(column.width, lineHeight, values[position], "", 0, column.align, false, 0, "")
			}
			x += column.width
		}
		d.SetY(top + height)
		d.rule()
	}
	d.Ln(3)
}

func (d *pdfDoc) closing(row invoicerepo.Row) {
	// The totals and the account stay together on one page.
	_, pageHeight := d.GetPageSize()
	if d.GetY()+62 > pageHeight-20 {
		d.AddPage()
	}
	amount := func(label string, value int64, bold bool) {
		style := ""
		if bold {
			style = "B"
		}
		d.SetX(pageMargin + contentWidth - 84)
		d.font(style, 9.5)
		d.ink()
		d.CellFormat(46, 6, d.text(label), "", 0, "L", false, 0, "")
		d.CellFormat(38, 6, FormatMoney(row.Currency, value), "", 1, "R", false, 0, "")
	}
	amount("Subtotal", row.Subtotal, false)
	if row.TaxRateBP > 0 {
		amount("PPN "+formatPercent(row.TaxRateBP), row.TaxAmount, false)
	}
	amount("Total", row.Total, true)
	if row.PaidAmount > 0 {
		amount("Sudah dibayar", row.PaidAmount, false)
		amount("Sisa tagihan", row.Total-row.PaidAmount, true)
	}
	d.Ln(5)

	if row.PaymentAccountNumber != "" && row.Status != invoicedto.StatusPaid && row.Status != invoicedto.StatusCancelled {
		d.font("B", 9.5)
		d.ink()
		d.CellFormat(contentWidth, lineHeight, "Pembayaran ke", "", 1, "L", false, 0, "")
		d.font("", 9.5)
		d.MultiCell(contentWidth, lineHeight, d.text(row.PaymentBank+" "+row.PaymentAccountNumber+"\na.n. "+row.PaymentAccountName), "", "L", false)
		d.font("", 9)
		d.muted()
		if row.InvoiceNumber != nil {
			d.MultiCell(contentWidth, lineHeight, d.text("Cantumkan nomor invoice "+*row.InvoiceNumber+" di berita transfer."), "", "L", false)
		}
		d.Ln(3)
	}
	if row.Notes != "" {
		d.font("B", 9.5)
		d.ink()
		d.CellFormat(contentWidth, lineHeight, "Catatan", "", 1, "L", false, 0, "")
		d.font("", 9)
		d.MultiCell(contentWidth, 4.6, d.text(row.Notes), "", "L", false)
	}
}

// finishPages adds the footer and the mark once the number of pages is known.
func (d *pdfDoc) finishPages(number string, status string) {
	mark := map[string]string{
		invoicedto.StatusDraft: "DRAF", invoicedto.StatusPaid: "LUNAS", invoicedto.StatusCancelled: "DIBATALKAN",
	}[status]
	d.SetAutoPageBreak(false, 0)
	pages := d.PageCount()
	for page := 1; page <= pages; page++ {
		d.SetPage(page)
		d.SetXY(pageMargin, -14)
		d.font("", 8)
		d.muted()
		d.CellFormat(contentWidth/2, 5, d.text("Invoice "+number), "", 0, "L", false, 0, "")
		d.CellFormat(contentWidth/2, 5, fmt.Sprintf("Halaman %d dari %d", page, pages), "", 0, "R", false, 0, "")
		if mark == "" {
			continue
		}
		d.font("B", 64)
		d.SetTextColor(150, 158, 170)
		d.SetAlpha(0.22, "Normal")
		d.TransformBegin()
		d.TransformRotate(35, 105, 150)
		d.Text(105-d.GetStringWidth(mark)/2, 158, mark)
		d.TransformEnd()
		d.SetAlpha(1, "Normal")
	}
}

// formatPercent writes 1100 as "11%" and 1150 as "11,5%".
func formatPercent(basisPoints int) string {
	text := strconv.FormatFloat(float64(basisPoints)/100, 'f', -1, 64)
	return strings.Replace(text, ".", ",", 1) + "%"
}
