// Package today reads what waits for one person across the modules.
package today

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/kana-consultant/kantor/backend/internal/dto"
	repository "github.com/kana-consultant/kantor/backend/internal/repository"
)

type Repository struct {
	db repository.DBTX
}

func New(db repository.DBTX) *Repository {
	return &Repository{db: db}
}

// OpenTasks returns the caller's unfinished tasks in projects that are still
// running, by deadline.
func (r *Repository) OpenTasks(ctx context.Context, userID string) ([]dto.TodayTask, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	rows, err := repository.DB(ctx, r.db).Query(ctx, `
		SELECT kt.id::text, kt.title, p.id::text, p.name, kc.name, kt.priority,
			to_char(kt.start_date, 'YYYY-MM-DD'), to_char(kt.due_date AT TIME ZONE 'UTC', 'YYYY-MM-DD')
		FROM kanban_tasks kt
		JOIN kanban_columns kc ON kc.id = kt.column_id
		JOIN projects p ON p.id = kt.project_id
		WHERE kt.assignee_id = $1::uuid
			AND kc.column_type <> 'done' AND lower(kc.name) NOT IN ('done', 'archived')
			AND p.status NOT IN ('completed', 'archived')
		ORDER BY kt.due_date ASC NULLS LAST,
			CASE kt.priority WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
			kt.created_at
	`, userID)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (dto.TodayTask, error) {
		var task dto.TodayTask
		err := row.Scan(&task.ID, &task.Title, &task.ProjectID, &task.ProjectName, &task.ColumnName, &task.Priority, &task.StartDate, &task.DueDate)
		return task, err
	})
}

// approvalQueries select (id, title, person, amount, since, total, employee),
// oldest first. The window count gives the total next to the limited rows.
var approvalQueries = map[string]string{
	dto.ApprovalReimbursementReview: `
		SELECT r.id::text, r.title, e.full_name, r.amount, r.created_at, COUNT(*) OVER (), NULL::text
		FROM reimbursements r JOIN employees e ON e.id = r.employee_id
		WHERE r.status = 'submitted' ORDER BY r.created_at LIMIT $1`,
	dto.ApprovalReimbursementPayment: `
		SELECT r.id::text, r.title, e.full_name, r.amount, COALESCE(r.manager_action_at, r.updated_at), COUNT(*) OVER (), NULL::text
		FROM reimbursements r JOIN employees e ON e.id = r.employee_id
		WHERE r.status = 'approved' ORDER BY 5 LIMIT $1`,
	dto.ApprovalDebtReview: `
		SELECT d.id::text, d.title, COALESCE(e.full_name, d.counterparty_name), d.principal_amount, d.created_at, COUNT(*) OVER (), NULL::text
		FROM debts d LEFT JOIN employees e ON e.id = d.employee_id
		WHERE d.status = 'submitted' ORDER BY d.created_at LIMIT $1`,
	dto.ApprovalDebtDisburse: `
		SELECT d.id::text, d.title, COALESCE(e.full_name, d.counterparty_name), d.principal_amount, COALESCE(d.reviewed_at, d.updated_at), COUNT(*) OVER (), NULL::text
		FROM debts d LEFT JOIN employees e ON e.id = d.employee_id
		WHERE d.status = 'approved' ORDER BY 5 LIMIT $1`,
	dto.ApprovalDebtRepayment: `
		SELECT d.id::text, d.title, COALESCE(e.full_name, d.counterparty_name), i.amount, i.created_at, COUNT(*) OVER (), NULL::text
		FROM debt_installments i JOIN debts d ON d.id = i.debt_id LEFT JOIN employees e ON e.id = d.employee_id
		WHERE i.status = 'pending' ORDER BY i.created_at LIMIT $1`,
	dto.ApprovalFinanceReview: `
		SELECT f.id::text, f.description, COALESCE(u.full_name, ''), f.amount, f.updated_at, COUNT(*) OVER (), NULL::text
		FROM finance_records f LEFT JOIN users u ON u.id = f.submitted_by
		WHERE f.approval_status = 'pending_review' ORDER BY f.updated_at LIMIT $1`,
	dto.ApprovalBonusReview: `
		SELECT b.id::text, b.reason, e.full_name, NULL::bigint, b.created_at, COUNT(*) OVER (), b.employee_id::text
		FROM bonuses b JOIN employees e ON e.id = b.employee_id
		WHERE b.approval_status = 'pending' ORDER BY b.created_at LIMIT $1`,
}

func (r *Repository) Approvals(ctx context.Context, kind string, limit int) (dto.TodayApproval, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	group := dto.TodayApproval{Kind: kind, Items: make([]dto.TodayApprovalItem, 0, limit)}
	rows, err := repository.DB(ctx, r.db).Query(ctx, approvalQueries[kind], limit)
	if err != nil {
		return group, err
	}
	defer rows.Close()
	for rows.Next() {
		var item dto.TodayApprovalItem
		if err := rows.Scan(&item.ID, &item.Title, &item.Person, &item.Amount, &item.Since, &group.Count, &item.EmployeeID); err != nil {
			return group, err
		}
		group.Items = append(group.Items, item)
	}
	return group, rows.Err()
}

// ProjectDeadlines covers running projects the caller made or is a member of.
func (r *Repository) ProjectDeadlines(ctx context.Context, userID string, until string) ([]dto.TodayDeadline, error) {
	return r.deadlines(ctx, dto.DeadlineProject, `
		SELECT p.id::text, p.name, '', to_char(p.deadline AT TIME ZONE 'UTC', 'YYYY-MM-DD')
		FROM projects p
		WHERE p.deadline IS NOT NULL
			AND (p.deadline AT TIME ZONE 'UTC')::date <= $1::date
			AND p.status NOT IN ('completed', 'archived')
			AND (p.created_by = $2::uuid OR EXISTS (
				SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = $2::uuid))
	`, until, userID)
}

func (r *Repository) InvoiceDeadlines(ctx context.Context, until string) ([]dto.TodayDeadline, error) {
	return r.deadlines(ctx, dto.DeadlineInvoice, `
		SELECT i.id::text, COALESCE(i.invoice_number, i.title), COALESCE(i.bill_to->>'name', lp.name), to_char(i.due_date, 'YYYY-MM-DD')
		FROM client_invoices i JOIN legal_parties lp ON lp.id = i.party_id
		WHERE i.status = 'issued' AND i.due_date <= $1::date
	`, until)
}

// SubscriptionDeadlines covers renewals of subscriptions the caller is the PIC of.
func (r *Repository) SubscriptionDeadlines(ctx context.Context, userID string, until string) ([]dto.TodayDeadline, error) {
	return r.deadlines(ctx, dto.DeadlineSubscription, `
		SELECT s.id::text, s.name, s.vendor, to_char(s.renewal_date, 'YYYY-MM-DD')
		FROM subscriptions s JOIN employees e ON e.id = s.pic_employee_id
		WHERE s.status = 'active' AND s.renewal_date <= $1::date AND e.user_id = $2::uuid
	`, until, userID)
}

func (r *Repository) deadlines(ctx context.Context, kind string, query string, args ...any) ([]dto.TodayDeadline, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	rows, err := repository.DB(ctx, r.db).Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (dto.TodayDeadline, error) {
		deadline := dto.TodayDeadline{Kind: kind}
		err := row.Scan(&deadline.ID, &deadline.Title, &deadline.Detail, &deadline.Date)
		return deadline, err
	})
}
