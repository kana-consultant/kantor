package hris

import (
	"context"
	"encoding/json"
	"errors"
	"path"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/kana-consultant/kantor/backend/internal/model"
	repository "github.com/kana-consultant/kantor/backend/internal/repository"
)

var (
	ErrDebtNotFound            = errors.New("debt not found")
	ErrDebtInstallmentNotFound = errors.New("debt installment not found")
	ErrDebtAttachmentNotFound  = errors.New("debt attachment not found")
)

// debtColumns reads a debt with its names and the totals of its installments.
const debtColumns = `
	d.id::text, d.kind, d.employee_id::text, COALESCE(e.full_name, ''), e.user_id::text,
	d.counterparty_name, d.counterparty_contact, d.title, d.principal_amount,
	COALESCE(i.paid, 0), COALESCE(i.cnt, 0), to_char(i.last_paid_on, 'YYYY-MM-DD'),
	COALESCE(i.pending, 0), COALESCE(i.pending_cnt, 0),
	d.planned_installments, to_char(d.due_date, 'YYYY-MM-DD'), d.notes, d.status,
	d.requested_by::text, COALESCE(rq.full_name, ''), d.reviewed_by::text, COALESCE(rv.full_name, ''),
	d.reviewed_at, d.review_notes, to_char(d.disbursed_on, 'YYYY-MM-DD'), d.disbursement_notes,
	d.attachments, d.paid_off_at, d.created_at, d.updated_at`

const debtJoins = `
	LEFT JOIN employees e ON e.id = d.employee_id
	LEFT JOIN users rq ON rq.id = d.requested_by
	LEFT JOIN users rv ON rv.id = d.reviewed_by
	LEFT JOIN LATERAL (
		SELECT
			SUM(amount) FILTER (WHERE status = 'confirmed')::bigint AS paid,
			COUNT(*) FILTER (WHERE status = 'confirmed')::int AS cnt,
			MAX(paid_on) FILTER (WHERE status = 'confirmed') AS last_paid_on,
			SUM(amount) FILTER (WHERE status = 'pending')::bigint AS pending,
			COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_cnt
		FROM debt_installments WHERE debt_id = d.id
	) i ON TRUE`

func scanDebt(row pgx.Row, item *model.Debt) error {
	var attachments []byte
	if err := row.Scan(
		&item.ID, &item.Kind, &item.EmployeeID, &item.EmployeeName, &item.EmployeeUserID,
		&item.CounterpartyName, &item.CounterpartyContact, &item.Title, &item.PrincipalAmount,
		&item.PaidAmount, &item.InstallmentCount, &item.LastPaidOn,
		&item.PendingAmount, &item.PendingCount,
		&item.PlannedInstallments, &item.DueDate, &item.Notes, &item.Status,
		&item.RequestedBy, &item.RequestedByName, &item.ReviewedBy, &item.ReviewedByName,
		&item.ReviewedAt, &item.ReviewNotes, &item.DisbursedOn, &item.DisbursementNotes,
		&attachments, &item.PaidOffAt, &item.CreatedAt, &item.UpdatedAt,
	); err != nil {
		return err
	}
	item.OutstandingAmount = item.PrincipalAmount - item.PaidAmount
	return decodeAttachments(attachments, &item.Attachments)
}

func decodeAttachments(raw []byte, target *[]string) error {
	*target = []string{}
	if len(raw) == 0 {
		return nil
	}
	return json.Unmarshal(raw, target)
}

type DebtsRepository struct {
	db repository.DBTX
}

func NewDebtsRepository(db repository.DBTX) *DebtsRepository {
	return &DebtsRepository{db: db}
}

// DebtFilter: OwnerUserID limits the result to the kasbon of the employee
// linked to that user (callers without hris:debt:view_all).
type DebtFilter struct {
	Kind        string
	Status      string
	EmployeeID  string
	OwnerUserID string
	Search      string
	Limit       int
	Offset      int
}

func (r *DebtsRepository) List(ctx context.Context, filter DebtFilter) ([]model.Debt, int64, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	where := `
		WHERE ($1 = '' OR d.kind = $1)
		  AND ($2 = '' OR d.status = $2)
		  AND ($3 = '' OR d.employee_id = NULLIF($3, '')::uuid)
		  AND ($4 = '' OR (d.kind = 'employee' AND e.user_id = NULLIF($4, '')::uuid))
		  AND ($5 = '' OR d.title ILIKE '%' || $5 || '%' OR e.full_name ILIKE '%' || $5 || '%' OR d.counterparty_name ILIKE '%' || $5 || '%')`
	args := []any{filter.Kind, filter.Status, filter.EmployeeID, filter.OwnerUserID, strings.TrimSpace(filter.Search)}

	var total int64
	if err := repository.DB(ctx, r.db).QueryRow(ctx, `
		SELECT COUNT(*) FROM debts d LEFT JOIN employees e ON e.id = d.employee_id `+where, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	rows, err := repository.DB(ctx, r.db).Query(ctx, `
		SELECT `+debtColumns+` FROM debts d `+debtJoins+where+`
		ORDER BY CASE d.status WHEN 'submitted' THEN 0 WHEN 'approved' THEN 1 WHEN 'active' THEN 2 ELSE 3 END,
			d.created_at DESC, d.id
		LIMIT $6 OFFSET $7
	`, append(args, filter.Limit, filter.Offset)...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	items := make([]model.Debt, 0)
	for rows.Next() {
		var item model.Debt
		if err := scanDebt(rows, &item); err != nil {
			return nil, 0, err
		}
		items = append(items, item)
	}
	return items, total, rows.Err()
}

func (r *DebtsRepository) Get(ctx context.Context, id string) (model.Debt, error) {
	return r.get(ctx, id, false)
}

// GetForUpdate locks the debt row (call inside WithTx).
func (r *DebtsRepository) GetForUpdate(ctx context.Context, id string) (model.Debt, error) {
	return r.get(ctx, id, true)
}

func (r *DebtsRepository) get(ctx context.Context, id string, lock bool) (model.Debt, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	if lock {
		// FOR UPDATE cannot lock the outer side of the joins; lock the row
		// first, then read it with its totals.
		var locked string
		err := repository.DB(ctx, r.db).QueryRow(ctx, `SELECT id::text FROM debts WHERE id = $1::uuid FOR UPDATE`, id).Scan(&locked)
		if errors.Is(err, pgx.ErrNoRows) {
			return model.Debt{}, ErrDebtNotFound
		}
		if err != nil {
			return model.Debt{}, err
		}
	}
	var item model.Debt
	err := scanDebt(repository.DB(ctx, r.db).QueryRow(ctx, `SELECT `+debtColumns+` FROM debts d `+debtJoins+` WHERE d.id = $1::uuid`, id), &item)
	if errors.Is(err, pgx.ErrNoRows) {
		return model.Debt{}, ErrDebtNotFound
	}
	return item, err
}

// DebtParams are the columns a create or edit writes.
type DebtParams struct {
	Kind                string
	EmployeeID          *string
	CounterpartyName    string
	CounterpartyContact string
	Title               string
	PrincipalAmount     int64
	PlannedInstallments *int
	DueDate             *string
	Notes               string
	Status              string
	DisbursedOn         *string
	RequestedBy         string
}

func (r *DebtsRepository) Create(ctx context.Context, params DebtParams) (string, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	var id string
	err := repository.DB(ctx, r.db).QueryRow(ctx, `
		INSERT INTO debts (
			kind, employee_id, counterparty_name, counterparty_contact, title, principal_amount,
			planned_installments, due_date, notes, status, disbursed_on, disbursed_by, requested_by
		)
		VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8::date, $9, $10, $11::date,
			CASE WHEN $11::date IS NULL THEN NULL ELSE NULLIF($12, '')::uuid END, NULLIF($12, '')::uuid)
		RETURNING id::text
	`, params.Kind, params.EmployeeID, params.CounterpartyName, params.CounterpartyContact, params.Title, params.PrincipalAmount,
		params.PlannedInstallments, params.DueDate, params.Notes, params.Status, params.DisbursedOn, params.RequestedBy,
	).Scan(&id)
	return id, err
}

// Update rewrites the editable fields. DisbursedOn is written only for an
// external debt (its received date); Kind, employee and status stay.
func (r *DebtsRepository) Update(ctx context.Context, id string, params DebtParams) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	tag, err := repository.DB(ctx, r.db).Exec(ctx, `
		UPDATE debts SET
			counterparty_name = $2, counterparty_contact = $3, title = $4, principal_amount = $5,
			planned_installments = $6, due_date = $7::date, notes = $8,
			disbursed_on = CASE WHEN kind = 'external' THEN COALESCE($9::date, disbursed_on) ELSE disbursed_on END,
			updated_at = NOW()
		WHERE id = $1::uuid
	`, id, params.CounterpartyName, params.CounterpartyContact, params.Title, params.PrincipalAmount,
		params.PlannedInstallments, params.DueDate, params.Notes, params.DisbursedOn)
	return expectOne(tag.RowsAffected(), err, ErrDebtNotFound)
}

func (r *DebtsRepository) Review(ctx context.Context, id string, status string, actorID string, notes string) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	tag, err := repository.DB(ctx, r.db).Exec(ctx, `
		UPDATE debts SET status = $2, reviewed_by = NULLIF($3, '')::uuid, reviewed_at = NOW(), review_notes = $4, updated_at = NOW()
		WHERE id = $1::uuid
	`, id, status, actorID, notes)
	return expectOne(tag.RowsAffected(), err, ErrDebtNotFound)
}

func (r *DebtsRepository) Cancel(ctx context.Context, id string) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	tag, err := repository.DB(ctx, r.db).Exec(ctx, `UPDATE debts SET status = 'cancelled', updated_at = NOW() WHERE id = $1::uuid`, id)
	return expectOne(tag.RowsAffected(), err, ErrDebtNotFound)
}

func (r *DebtsRepository) Disburse(ctx context.Context, id string, on string, actorID string, notes string) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	tag, err := repository.DB(ctx, r.db).Exec(ctx, `
		UPDATE debts SET status = 'active', disbursed_on = $2::date, disbursed_by = NULLIF($3, '')::uuid,
			disbursement_notes = $4, updated_at = NOW()
		WHERE id = $1::uuid
	`, id, on, actorID, notes)
	return expectOne(tag.RowsAffected(), err, ErrDebtNotFound)
}

// SetPaidOff moves an active debt to paid_off, or a paid_off one back to
// active (an installment was removed).
func (r *DebtsRepository) SetPaidOff(ctx context.Context, id string, paidOff bool) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	status := model.DebtStatusActive
	if paidOff {
		status = model.DebtStatusPaidOff
	}
	tag, err := repository.DB(ctx, r.db).Exec(ctx, `
		UPDATE debts SET status = $2, paid_off_at = CASE WHEN $2 = 'paid_off' THEN NOW() ELSE NULL END, updated_at = NOW()
		WHERE id = $1::uuid
	`, id, status)
	return expectOne(tag.RowsAffected(), err, ErrDebtNotFound)
}

func (r *DebtsRepository) Delete(ctx context.Context, id string) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	tag, err := repository.DB(ctx, r.db).Exec(ctx, `DELETE FROM debts WHERE id = $1::uuid`, id)
	return expectOne(tag.RowsAffected(), err, ErrDebtNotFound)
}

func (r *DebtsRepository) AddAttachments(ctx context.Context, id string, paths []string) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	payload, err := json.Marshal(paths)
	if err != nil {
		return err
	}
	tag, err := repository.DB(ctx, r.db).Exec(ctx, `
		UPDATE debts SET attachments = attachments || $2::jsonb, updated_at = NOW() WHERE id = $1::uuid
	`, id, payload)
	return expectOne(tag.RowsAffected(), err, ErrDebtNotFound)
}

const installmentColumns = `
	i.id::text, i.debt_id::text, to_char(i.paid_on, 'YYYY-MM-DD'), i.amount, i.method, i.notes,
	i.attachments, i.status, i.recorded_by::text, COALESCE(u.full_name, ''),
	i.submitted_by::text, COALESCE(us.full_name, ''), i.reviewed_by::text, COALESCE(ur.full_name, ''),
	i.reviewed_at, i.review_notes, i.created_at`

const installmentJoins = `
	LEFT JOIN users u ON u.id = i.recorded_by
	LEFT JOIN users us ON us.id = i.submitted_by
	LEFT JOIN users ur ON ur.id = i.reviewed_by`

func scanInstallment(row pgx.Row, item *model.DebtInstallment) error {
	var attachments []byte
	if err := row.Scan(
		&item.ID, &item.DebtID, &item.PaidOn, &item.Amount, &item.Method, &item.Notes,
		&attachments, &item.Status, &item.RecordedBy, &item.RecordedByName,
		&item.SubmittedBy, &item.SubmittedByName, &item.ReviewedBy, &item.ReviewedByName,
		&item.ReviewedAt, &item.ReviewNotes, &item.CreatedAt,
	); err != nil {
		return err
	}
	return decodeAttachments(attachments, &item.Attachments)
}

func (r *DebtsRepository) ListInstallments(ctx context.Context, debtID string) ([]model.DebtInstallment, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	rows, err := repository.DB(ctx, r.db).Query(ctx, `
		SELECT `+installmentColumns+`
		FROM debt_installments i `+installmentJoins+`
		WHERE i.debt_id = $1::uuid
		ORDER BY i.paid_on ASC, i.created_at ASC
	`, debtID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]model.DebtInstallment, 0)
	for rows.Next() {
		var item model.DebtInstallment
		if err := scanInstallment(rows, &item); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *DebtsRepository) GetInstallment(ctx context.Context, debtID string, installmentID string) (model.DebtInstallment, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	var item model.DebtInstallment
	err := scanInstallment(repository.DB(ctx, r.db).QueryRow(ctx, `
		SELECT `+installmentColumns+`
		FROM debt_installments i `+installmentJoins+`
		WHERE i.debt_id = $1::uuid AND i.id = $2::uuid
	`, debtID, installmentID), &item)
	if errors.Is(err, pgx.ErrNoRows) {
		return model.DebtInstallment{}, ErrDebtInstallmentNotFound
	}
	return item, err
}

// InstallmentParams: HR records a confirmed installment (RecordedBy); an
// employee submits a pending one (SubmittedBy).
type InstallmentParams struct {
	PaidOn      string
	Amount      int64
	Method      string
	Notes       string
	Status      string
	RecordedBy  string
	SubmittedBy string
}

func (r *DebtsRepository) CreateInstallment(ctx context.Context, debtID string, params InstallmentParams) (string, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	var id string
	err := repository.DB(ctx, r.db).QueryRow(ctx, `
		INSERT INTO debt_installments (debt_id, paid_on, amount, method, notes, status, recorded_by, submitted_by)
		VALUES ($1::uuid, $2::date, $3, $4, $5, $6, NULLIF($7, '')::uuid, NULLIF($8, '')::uuid)
		RETURNING id::text
	`, debtID, params.PaidOn, params.Amount, params.Method, params.Notes, params.Status, params.RecordedBy, params.SubmittedBy).Scan(&id)
	return id, err
}

// ReviewInstallment confirms or rejects a pending repayment proof.
func (r *DebtsRepository) ReviewInstallment(ctx context.Context, debtID string, installmentID string, status string, actorID string, notes string) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	tag, err := repository.DB(ctx, r.db).Exec(ctx, `
		UPDATE debt_installments
		SET status = $3, reviewed_by = NULLIF($4, '')::uuid, reviewed_at = NOW(), review_notes = $5
		WHERE debt_id = $1::uuid AND id = $2::uuid AND status = 'pending'
	`, debtID, installmentID, status, actorID, notes)
	return expectOne(tag.RowsAffected(), err, ErrDebtInstallmentNotFound)
}

func (r *DebtsRepository) DeleteInstallment(ctx context.Context, debtID string, installmentID string) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	tag, err := repository.DB(ctx, r.db).Exec(ctx, `
		DELETE FROM debt_installments WHERE debt_id = $1::uuid AND id = $2::uuid
	`, debtID, installmentID)
	return expectOne(tag.RowsAffected(), err, ErrDebtInstallmentNotFound)
}

func (r *DebtsRepository) AddInstallmentAttachments(ctx context.Context, debtID string, installmentID string, paths []string) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	payload, err := json.Marshal(paths)
	if err != nil {
		return err
	}
	tag, err := repository.DB(ctx, r.db).Exec(ctx, `
		UPDATE debt_installments SET attachments = attachments || $3::jsonb
		WHERE debt_id = $1::uuid AND id = $2::uuid
	`, debtID, installmentID, payload)
	return expectOne(tag.RowsAffected(), err, ErrDebtInstallmentNotFound)
}

// Summary totals the open loans. ownerUserID limits it to that user's own
// kasbon.
func (r *DebtsRepository) Summary(ctx context.Context, ownerUserID string) (model.DebtSummary, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	summary := model.DebtSummary{Self: ownerUserID != ""}
	err := repository.DB(ctx, r.db).QueryRow(ctx, `
		SELECT
			COALESCE(SUM(d.principal_amount - COALESCE(i.paid, 0)) FILTER (WHERE d.kind = 'employee' AND d.status = 'active'), 0)::bigint,
			COUNT(*) FILTER (WHERE d.kind = 'employee' AND d.status = 'active')::int,
			COUNT(*) FILTER (WHERE d.kind = 'employee' AND d.status = 'submitted')::int,
			COUNT(*) FILTER (WHERE d.kind = 'employee' AND d.status = 'approved')::int,
			COALESCE(SUM(d.principal_amount - COALESCE(i.paid, 0)) FILTER (WHERE d.kind = 'external' AND d.status = 'active'), 0)::bigint,
			COUNT(*) FILTER (WHERE d.kind = 'external' AND d.status = 'active')::int,
			COALESCE(SUM(i.pending_cnt), 0)::int
		FROM debts d
		LEFT JOIN employees e ON e.id = d.employee_id
		LEFT JOIN LATERAL (
			SELECT SUM(amount) FILTER (WHERE status = 'confirmed')::bigint AS paid,
				COUNT(*) FILTER (WHERE status = 'pending') AS pending_cnt
			FROM debt_installments WHERE debt_id = d.id
		) i ON TRUE
		WHERE ($1 = '' OR (d.kind = 'employee' AND e.user_id = NULLIF($1, '')::uuid))
	`, ownerUserID).Scan(
		&summary.EmployeeOutstanding, &summary.EmployeeActive, &summary.PendingRequests, &summary.ApprovedUnpaid,
		&summary.ExternalOutstanding, &summary.ExternalActive, &summary.PendingRepayments,
	)
	return summary, err
}

// FindAttachmentPath returns the stored path of a proof file of the debt or
// of one of its installments, matched by file name.
func (r *DebtsRepository) FindAttachmentPath(ctx context.Context, debtID string, filename string) (string, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	rows, err := repository.DB(ctx, r.db).Query(ctx, `
		SELECT value FROM debts d, jsonb_array_elements_text(d.attachments) WHERE d.id = $1::uuid
		UNION ALL
		SELECT value FROM debt_installments i, jsonb_array_elements_text(i.attachments) WHERE i.debt_id = $1::uuid
	`, debtID)
	if err != nil {
		return "", err
	}
	defer rows.Close()

	for rows.Next() {
		var stored string
		if err := rows.Scan(&stored); err != nil {
			return "", err
		}
		if path.Base(stored) == filename {
			return stored, nil
		}
	}
	if err := rows.Err(); err != nil {
		return "", err
	}
	return "", ErrDebtAttachmentNotFound
}

// WithTx runs fn in one transaction; fn receives a ctx bound to it.
func (r *DebtsRepository) WithTx(ctx context.Context, fn func(ctx context.Context) error) (err error) {
	tx, err := repository.DB(ctx, r.db).Begin(ctx)
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			_ = tx.Rollback(context.Background())
		}
	}()
	if err = fn(repository.WithConn(ctx, tx)); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func expectOne(affected int64, err error, notFound error) error {
	if err != nil {
		return err
	}
	if affected == 0 {
		return notFound
	}
	return nil
}
