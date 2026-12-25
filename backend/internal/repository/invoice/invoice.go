// Package invoice stores client invoices and their payments.
package invoice

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	invoicedto "github.com/kana-consultant/kantor/backend/internal/dto/invoice"
	repository "github.com/kana-consultant/kantor/backend/internal/repository"
)

var (
	ErrNotFound        = errors.New("invoice not found")
	ErrPaymentNotFound = errors.New("invoice payment not found")
	// ErrReference: the client, SOW or project of the invoice does not exist.
	ErrReference = errors.New("invoice reference not found")
)

type Repository struct {
	db repository.DBTX
}

func New(db repository.DBTX) *Repository {
	return &Repository{db: db}
}

// Row is an invoice with its names and what was paid on it.
type Row struct {
	ID, PartyID, PartyName, PartyAddress, PartyContact, PartyEmail string
	SOWDocumentID, SOWNumber, SOWTitle                             *string
	ProjectID, ProjectName                                         *string
	Status, Title                                                  string
	InvoiceNumber, IssueDate, DueDate                              *string
	Currency                                                       string
	Items                                                          []invoicedto.Item
	TaxRateBP                                                      int
	Subtotal, TaxAmount, Total, PaidAmount                         int64
	PaymentCount                                                   int
	PaymentBank, PaymentAccountNumber, PaymentAccountName, Notes   string
	BillTo, Issuer                                                 *invoicedto.Contact
	IssuedAt, PaidAt, LastSentAt                                   *time.Time
	CreatedAt, UpdatedAt                                           time.Time
}

const selectInvoice = `
	SELECT i.id::text, i.party_id::text, lp.name, lp.address, lp.contact_name, lp.email,
		i.sow_document_id::text, sow.doc_number, sow.title, i.project_id::text, p.name,
		i.status, i.title, i.invoice_number, to_char(i.issue_date, 'YYYY-MM-DD'), to_char(i.due_date, 'YYYY-MM-DD'),
		i.currency, i.items, i.tax_rate_bp, i.subtotal, i.tax_amount, i.total,
		COALESCE(pay.paid, 0), COALESCE(pay.cnt, 0),
		i.payment_bank, i.payment_account_number, i.payment_account_name, i.notes,
		i.bill_to, i.issuer, i.issued_at, i.paid_at, i.last_sent_at, i.created_at, i.updated_at
	FROM client_invoices i
	JOIN legal_parties lp ON lp.id = i.party_id
	LEFT JOIN legal_documents sow ON sow.id = i.sow_document_id
	LEFT JOIN projects p ON p.id = i.project_id
	LEFT JOIN LATERAL (
		SELECT SUM(amount)::bigint AS paid, COUNT(*)::int AS cnt FROM client_invoice_payments WHERE invoice_id = i.id
	) pay ON TRUE`

func scanRow(row pgx.CollectableRow) (Row, error) {
	var item Row
	var items, billTo, issuer []byte
	if err := row.Scan(
		&item.ID, &item.PartyID, &item.PartyName, &item.PartyAddress, &item.PartyContact, &item.PartyEmail,
		&item.SOWDocumentID, &item.SOWNumber, &item.SOWTitle, &item.ProjectID, &item.ProjectName,
		&item.Status, &item.Title, &item.InvoiceNumber, &item.IssueDate, &item.DueDate,
		&item.Currency, &items, &item.TaxRateBP, &item.Subtotal, &item.TaxAmount, &item.Total,
		&item.PaidAmount, &item.PaymentCount,
		&item.PaymentBank, &item.PaymentAccountNumber, &item.PaymentAccountName, &item.Notes,
		&billTo, &issuer, &item.IssuedAt, &item.PaidAt, &item.LastSentAt, &item.CreatedAt, &item.UpdatedAt,
	); err != nil {
		return Row{}, err
	}
	if err := json.Unmarshal(items, &item.Items); err != nil {
		return Row{}, fmt.Errorf("invoice %s items: %w", item.ID, err)
	}
	for _, contact := range []struct {
		raw    []byte
		target **invoicedto.Contact
	}{{billTo, &item.BillTo}, {issuer, &item.Issuer}} {
		if len(contact.raw) == 0 {
			continue
		}
		if err := json.Unmarshal(contact.raw, contact.target); err != nil {
			return Row{}, fmt.Errorf("invoice %s names: %w", item.ID, err)
		}
	}
	return item, nil
}

type Filter struct {
	// State is a stored status, "partial" or "overdue".
	State     string
	PartyID   string
	ProjectID string
	Search    string
	Today     string
}

func (r *Repository) List(ctx context.Context, filter Filter) ([]Row, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	conditions := []string{"TRUE"}
	args := []any{}
	add := func(condition string, value any) {
		args = append(args, value)
		conditions = append(conditions, strings.ReplaceAll(condition, "$?", fmt.Sprintf("$%d", len(args))))
	}
	switch filter.State {
	case "":
	case invoicedto.StateOverdue:
		add("i.status = 'issued' AND i.due_date < $?::date", filter.Today)
	case invoicedto.StatePartial:
		conditions = append(conditions, "i.status = 'issued' AND COALESCE(pay.paid, 0) > 0")
	default:
		add("i.status = $?", filter.State)
	}
	if filter.PartyID != "" {
		add("i.party_id::text = $?", filter.PartyID)
	}
	if filter.ProjectID != "" {
		add("i.project_id::text = $?", filter.ProjectID)
	}
	if filter.Search != "" {
		add("(i.title ILIKE $? OR i.invoice_number ILIKE $? OR lp.name ILIKE $?)", "%"+filter.Search+"%")
	}
	// Open invoices by due date first, then the rest by the latest change.
	rows, err := repository.DB(ctx, r.db).Query(ctx, selectInvoice+`
		WHERE `+strings.Join(conditions, " AND ")+`
		ORDER BY CASE i.status WHEN 'issued' THEN 0 WHEN 'draft' THEN 1 WHEN 'paid' THEN 2 ELSE 3 END,
			CASE WHEN i.status = 'issued' THEN i.due_date END, i.created_at DESC`, args...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, scanRow)
}

func (r *Repository) Get(ctx context.Context, id string) (Row, error) {
	return r.get(ctx, id, "")
}

// GetForUpdate locks the invoice; call it inside WithTx.
func (r *Repository) GetForUpdate(ctx context.Context, id string) (Row, error) {
	return r.get(ctx, id, " FOR UPDATE OF i")
}

func (r *Repository) get(ctx context.Context, id string, lock string) (Row, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	rows, err := repository.DB(ctx, r.db).Query(ctx, selectInvoice+` WHERE i.id::text = $1`+lock, id)
	if err != nil {
		return Row{}, err
	}
	row, err := pgx.CollectExactlyOneRow(rows, scanRow)
	if errors.Is(err, pgx.ErrNoRows) {
		return Row{}, ErrNotFound
	}
	return row, err
}

// Params are the editable fields plus the totals worked out from them.
type Params struct {
	PartyID                                                      string
	SOWDocumentID, ProjectID, IssueDate, DueDate                 *string
	Title, Currency                                              string
	Items                                                        []invoicedto.Item
	TaxRateBP                                                    int
	Subtotal, TaxAmount, Total                                   int64
	PaymentBank, PaymentAccountNumber, PaymentAccountName, Notes string
}

func (p Params) args() ([]any, error) {
	items, err := json.Marshal(p.Items)
	if err != nil {
		return nil, err
	}
	return []any{
		p.PartyID, p.SOWDocumentID, p.ProjectID, p.Title, p.IssueDate, p.DueDate, p.Currency, items,
		p.TaxRateBP, p.Subtotal, p.TaxAmount, p.Total,
		p.PaymentBank, p.PaymentAccountNumber, p.PaymentAccountName, p.Notes,
	}, nil
}

func mapWriteError(err error) error {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23503" {
		return ErrReference
	}
	return err
}

func (r *Repository) Create(ctx context.Context, params Params, createdBy string) (string, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	args, err := params.args()
	if err != nil {
		return "", err
	}
	var id string
	err = repository.DB(ctx, r.db).QueryRow(ctx, `
		INSERT INTO client_invoices (party_id, sow_document_id, project_id, title, issue_date, due_date, currency, items,
			tax_rate_bp, subtotal, tax_amount, total, payment_bank, payment_account_number, payment_account_name, notes, created_by)
		VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5::date, $6::date, $7, $8::jsonb, $9, $10, $11, $12, $13, $14, $15, $16, $17::uuid)
		RETURNING id::text`, append(args, createdBy)...).Scan(&id)
	return id, mapWriteError(err)
}

// Update replaces the editable fields. A new due date may be reminded again.
func (r *Repository) Update(ctx context.Context, id string, params Params) error {
	args, err := params.args()
	if err != nil {
		return err
	}
	return r.exec(ctx, `
		UPDATE client_invoices SET party_id = $1::uuid, sow_document_id = $2::uuid, project_id = $3::uuid, title = $4,
			issue_date = $5::date, due_date = $6::date, currency = $7, items = $8::jsonb,
			tax_rate_bp = $9, subtotal = $10, tax_amount = $11, total = $12,
			payment_bank = $13, payment_account_number = $14, payment_account_name = $15, notes = $16,
			reminded_on = CASE WHEN due_date IS DISTINCT FROM $6::date THEN NULL ELSE reminded_on END,
			updated_at = NOW()
		WHERE id = $17::uuid`, append(args, id)...)
}

type IssueParams struct {
	SeqNo              int
	Number             string
	IssueDate, DueDate string
	BillTo, Issuer     invoicedto.Contact
}

// SetIssued gives the invoice its number and freezes the names on it. An
// invoice that already has a number keeps it.
func (r *Repository) SetIssued(ctx context.Context, id string, params IssueParams) error {
	billTo, err := json.Marshal(params.BillTo)
	if err != nil {
		return err
	}
	issuer, err := json.Marshal(params.Issuer)
	if err != nil {
		return err
	}
	return r.exec(ctx, `
		UPDATE client_invoices SET status = 'issued', seq_no = COALESCE(seq_no, $2), invoice_number = COALESCE(invoice_number, $3),
			issue_date = $4::date, due_date = $5::date, bill_to = $6::jsonb, issuer = $7::jsonb,
			issued_at = COALESCE(issued_at, NOW()), updated_at = NOW()
		WHERE id = $1::uuid`, id, params.SeqNo, params.Number, params.IssueDate, params.DueDate, billTo, issuer)
}

// SetStatus moves an invoice between issued, paid and cancelled.
func (r *Repository) SetStatus(ctx context.Context, id string, status string) error {
	return r.exec(ctx, `
		UPDATE client_invoices SET status = $2, paid_at = CASE WHEN $2 = 'paid' THEN NOW() ELSE NULL END, updated_at = NOW()
		WHERE id = $1::uuid`, id, status)
}

// MarkSent leaves updated_at alone: the invoice itself did not change.
func (r *Repository) MarkSent(ctx context.Context, id string, at time.Time) error {
	return r.exec(ctx, `UPDATE client_invoices SET last_sent_at = $2 WHERE id = $1::uuid`, id, at)
}

func (r *Repository) Delete(ctx context.Context, id string) error {
	return r.exec(ctx, `DELETE FROM client_invoices WHERE id = $1::uuid AND status = 'draft'`, id)
}

func (r *Repository) exec(ctx context.Context, sql string, args ...any) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	tag, err := repository.DB(ctx, r.db).Exec(ctx, sql, args...)
	if err != nil {
		return mapWriteError(err)
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}

func (r *Repository) ListPayments(ctx context.Context, invoiceID string) ([]invoicedto.Payment, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	rows, err := repository.DB(ctx, r.db).Query(ctx, `
		SELECT pay.id::text, to_char(pay.paid_on, 'YYYY-MM-DD'), pay.amount, pay.method, pay.notes, u.full_name, pay.created_at
		FROM client_invoice_payments pay LEFT JOIN users u ON u.id = pay.recorded_by
		WHERE pay.invoice_id = $1::uuid ORDER BY pay.paid_on, pay.created_at`, invoiceID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (invoicedto.Payment, error) {
		var item invoicedto.Payment
		err := row.Scan(&item.ID, &item.PaidOn, &item.Amount, &item.Method, &item.Notes, &item.RecordedByName, &item.CreatedAt)
		return item, err
	})
}

func (r *Repository) AddPayment(ctx context.Context, invoiceID string, payment invoicedto.PaymentRequest, recordedBy string) error {
	return r.exec(ctx, `
		INSERT INTO client_invoice_payments (invoice_id, paid_on, amount, method, notes, recorded_by)
		VALUES ($1::uuid, $2::date, $3, $4, $5, $6::uuid)`,
		invoiceID, payment.PaidOn, payment.Amount, payment.Method, payment.Notes, recordedBy)
}

func (r *Repository) DeletePayment(ctx context.Context, invoiceID string, paymentID string) error {
	err := r.exec(ctx, `DELETE FROM client_invoice_payments WHERE invoice_id = $1::uuid AND id::text = $2`, invoiceID, paymentID)
	if errors.Is(err, ErrNotFound) {
		return ErrPaymentNotFound
	}
	return err
}

func (r *Repository) Summary(ctx context.Context, today string) (invoicedto.Summary, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	summary := invoicedto.Summary{Currencies: []invoicedto.CurrencySummary{}}
	db := repository.DB(ctx, r.db)
	if err := db.QueryRow(ctx, `SELECT COUNT(*) FROM client_invoices WHERE status = 'draft'`).Scan(&summary.DraftCount); err != nil {
		return summary, err
	}
	rows, err := db.Query(ctx, `
		SELECT i.currency,
			COALESCE(SUM(i.total - COALESCE(pay.paid, 0)) FILTER (WHERE i.status = 'issued'), 0)::bigint,
			COUNT(*) FILTER (WHERE i.status = 'issued'),
			COALESCE(SUM(i.total - COALESCE(pay.paid, 0)) FILTER (WHERE i.status = 'issued' AND i.due_date < $1::date), 0)::bigint,
			COUNT(*) FILTER (WHERE i.status = 'issued' AND i.due_date < $1::date),
			COALESCE(SUM(pay.this_month), 0)::bigint
		FROM client_invoices i
		LEFT JOIN LATERAL (
			SELECT SUM(amount) AS paid,
				SUM(amount) FILTER (WHERE paid_on >= date_trunc('month', $1::date) AND paid_on < date_trunc('month', $1::date) + INTERVAL '1 month') AS this_month
			FROM client_invoice_payments WHERE invoice_id = i.id
		) pay ON TRUE
		WHERE i.status IN ('issued', 'paid')
		GROUP BY i.currency ORDER BY i.currency = 'IDR' DESC, i.currency`, today)
	if err != nil {
		return summary, err
	}
	summary.Currencies, err = pgx.CollectRows(rows, func(row pgx.CollectableRow) (invoicedto.CurrencySummary, error) {
		var item invoicedto.CurrencySummary
		err := row.Scan(&item.Currency, &item.Outstanding, &item.OutstandingCount, &item.Overdue, &item.OverdueCount, &item.ReceivedThisMonth)
		return item, err
	})
	return summary, err
}

// ---------------------------------------------------------------------------
// Form options

func (r *Repository) Clients(ctx context.Context) ([]invoicedto.ClientOption, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	rows, err := repository.DB(ctx, r.db).Query(ctx, `SELECT id::text, name, email FROM legal_parties ORDER BY lower(name)`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (invoicedto.ClientOption, error) {
		var item invoicedto.ClientOption
		err := row.Scan(&item.ID, &item.Name, &item.Email)
		return item, err
	})
}

func (r *Repository) SOWs(ctx context.Context) ([]invoicedto.SOWOption, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	rows, err := repository.DB(ctx, r.db).Query(ctx, `
		SELECT d.id::text, d.title, d.doc_number, d.party_id::text, lp.name
		FROM legal_documents d JOIN legal_parties lp ON lp.id = d.party_id
		WHERE d.doc_type = 'sow' AND d.status <> 'cancelled' ORDER BY d.created_at DESC`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (invoicedto.SOWOption, error) {
		var item invoicedto.SOWOption
		err := row.Scan(&item.ID, &item.Title, &item.DocNumber, &item.PartyID, &item.PartyName)
		return item, err
	})
}

// projectAccess limits projects to the ones the caller made or is a member of;
// an empty user id means no limit.
const projectAccess = `($1 = '' OR p.created_by::text = $1 OR EXISTS (
	SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id::text = $1))`

func (r *Repository) Projects(ctx context.Context, userID string) ([]invoicedto.ProjectOption, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	rows, err := repository.DB(ctx, r.db).Query(ctx, `
		SELECT p.id::text, p.name, p.sow_document_id::text FROM projects p
		WHERE p.status <> 'archived' AND `+projectAccess+` ORDER BY lower(p.name)`, userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (invoicedto.ProjectOption, error) {
		var item invoicedto.ProjectOption
		err := row.Scan(&item.ID, &item.Name, &item.SOWDocumentID)
		return item, err
	})
}

func (r *Repository) CanAccessProject(ctx context.Context, userID string, projectID string) (bool, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	var allowed bool
	err := repository.DB(ctx, r.db).QueryRow(ctx, `
		SELECT EXISTS (SELECT 1 FROM projects p WHERE p.id::text = $2 AND `+projectAccess+`)`, userID, projectID).Scan(&allowed)
	return allowed, err
}

// LastPaymentDefaults returns the tax rate and account of the newest invoice.
func (r *Repository) LastPaymentDefaults(ctx context.Context) (invoicedto.Options, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	var options invoicedto.Options
	err := repository.DB(ctx, r.db).QueryRow(ctx, `
		SELECT tax_rate_bp, payment_bank, payment_account_number, payment_account_name FROM client_invoices
		WHERE payment_account_number <> '' ORDER BY created_at DESC LIMIT 1`).
		Scan(&options.TaxRateBP, &options.PaymentBank, &options.PaymentAccountNumber, &options.PaymentAccountName)
	if errors.Is(err, pgx.ErrNoRows) {
		return invoicedto.Options{}, nil
	}
	return options, err
}

// SOW is a scope of work with the form values billing needs.
type SOW struct {
	ID, PartyID, Title string
	Fields             map[string]any
	// ProjectID is the project linked to it, when there is exactly one.
	ProjectID *string
}

func (r *Repository) GetSOW(ctx context.Context, id string) (SOW, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	var sow SOW
	var fields []byte
	err := repository.DB(ctx, r.db).QueryRow(ctx, `
		SELECT d.id::text, d.party_id::text, d.title, d.fields,
			(SELECT CASE WHEN COUNT(*) = 1 THEN MIN(p.id::text) END FROM projects p WHERE p.sow_document_id = d.id)
		FROM legal_documents d WHERE d.id::text = $1 AND d.doc_type = 'sow' AND d.status <> 'cancelled'`, id).
		Scan(&sow.ID, &sow.PartyID, &sow.Title, &fields, &sow.ProjectID)
	if errors.Is(err, pgx.ErrNoRows) {
		return SOW{}, ErrReference
	}
	if err != nil {
		return SOW{}, err
	}
	return sow, json.Unmarshal(fields, &sow.Fields)
}

// BilledMilestones maps the milestones of a SOW to the invoice billing them.
func (r *Repository) BilledMilestones(ctx context.Context, sowID string) (map[string]string, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	rows, err := repository.DB(ctx, r.db).Query(ctx, `
		SELECT item->>'milestone', COALESCE(i.invoice_number, i.title)
		FROM client_invoices i, jsonb_array_elements(i.items) AS item
		WHERE i.sow_document_id = $1::uuid AND i.status <> 'cancelled' AND COALESCE(item->>'milestone', '') <> ''
		ORDER BY i.created_at`, sowID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	billed := map[string]string{}
	for rows.Next() {
		var milestone, invoice string
		if err := rows.Scan(&milestone, &invoice); err != nil {
			return nil, err
		}
		billed[milestone] = invoice
	}
	return billed, rows.Err()
}

// ---------------------------------------------------------------------------
// Reminder

// ListToRemind returns unpaid invoices due by dueBy that were not reminded
// since remindedBefore.
func (r *Repository) ListToRemind(ctx context.Context, dueBy string, remindedBefore string) ([]Row, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	rows, err := repository.DB(ctx, r.db).Query(ctx, selectInvoice+`
		WHERE i.status = 'issued' AND i.due_date <= $1::date AND (i.reminded_on IS NULL OR i.reminded_on <= $2::date)
		ORDER BY i.due_date, i.invoice_number`, dueBy, remindedBefore)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, scanRow)
}

func (r *Repository) MarkReminded(ctx context.Context, ids []string, on string) error {
	return r.exec(ctx, `UPDATE client_invoices SET reminded_on = $2::date WHERE id = ANY($1::uuid[])`, ids, on)
}

// WithTx runs fn in one transaction; fn receives a ctx bound to it.
func (r *Repository) WithTx(ctx context.Context, fn func(ctx context.Context) error) error {
	return pgx.BeginFunc(ctx, repository.DB(ctx, r.db), func(tx pgx.Tx) error {
		return fn(repository.WithConn(ctx, tx))
	})
}
