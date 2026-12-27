package marketing

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/kana-consultant/kantor/backend/internal/model"
	repository "github.com/kana-consultant/kantor/backend/internal/repository"
)

var (
	ErrLeadNotFound            = errors.New("lead not found")
	ErrLeadAssignedUserMissing = errors.New("lead assigned employee not found")
	ErrLeadCampaignMissing     = errors.New("lead campaign not found")
)

type LeadsRepository struct {
	db repository.DBTX
}

type UpsertLeadParams struct {
	Name           string
	Phone          *string
	Email          *string
	SourceChannel  string
	PipelineStatus string
	CampaignID     *string
	AssignedTo     *string
	Notes          *string
	CompanyName    *string
	EstimatedValue int64
	CreatedBy      string
	// IntakeMeta is raw JSON stored only on insert (public website form).
	IntakeMeta []byte
}

type ListLeadsParams struct {
	Page           int
	PerPage        int
	PipelineStatus string
	SourceChannel  string
	CampaignID     string
	AssignedTo     string
	DateFrom       string
	DateTo         string
	Search         string
	// IdleBefore keeps only open leads nobody touched since that moment.
	IdleBefore *time.Time
}

type CreateLeadActivityParams struct {
	LeadID       string
	ActivityType string
	Description  string
	OldStatus    *string
	NewStatus    *string
	CreatedBy    string
}

// leadLastActivitySQL is the last time anyone touched a lead: edited it, moved
// it, or logged a call, an e-mail, a meeting or a note.
const leadLastActivitySQL = `GREATEST(leads.updated_at, COALESCE((SELECT MAX(la.created_at) FROM lead_activities la WHERE la.lead_id = leads.id), leads.updated_at))`

const leadOpenSQL = `leads.pipeline_status NOT IN ('won', 'lost')`

func NewLeadsRepository(db repository.DBTX) *LeadsRepository {
	return &LeadsRepository{db: db}
}

func (r *LeadsRepository) CreateLead(ctx context.Context, params UpsertLeadParams) (model.Lead, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	if err := r.ensureEmployeeExists(ctx, params.AssignedTo); err != nil {
		return model.Lead{}, err
	}
	if err := r.ensureCampaignExists(ctx, params.CampaignID); err != nil {
		return model.Lead{}, err
	}

	row := repository.DB(ctx, r.db).QueryRow(ctx, `
		INSERT INTO leads (
			name, phone, email, source_channel, pipeline_status, campaign_id, assigned_to, notes, company_name, estimated_value, created_by, intake_meta
		)
		VALUES ($1, NULLIF($2, ''), NULLIF($3, ''), $4, $5, NULLIF($6, '')::uuid, NULLIF($7, '')::uuid, NULLIF($8, ''), NULLIF($9, ''), $10, $11::uuid, $12::jsonb)
		RETURNING id::text
	`,
		params.Name,
		nullableLeadText(params.Phone),
		nullableLeadText(params.Email),
		params.SourceChannel,
		params.PipelineStatus,
		nullableLeadText(params.CampaignID),
		nullableLeadText(params.AssignedTo),
		nullableLeadText(params.Notes),
		nullableLeadText(params.CompanyName),
		params.EstimatedValue,
		params.CreatedBy,
		nullableLeadJSON(params.IntakeMeta),
	)

	var leadID string
	if err := row.Scan(&leadID); err != nil {
		return model.Lead{}, err
	}

	return r.GetLeadByID(ctx, leadID)
}

func (r *LeadsRepository) ListLeads(ctx context.Context, params ListLeadsParams) ([]model.Lead, int64, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	filters := []string{"1=1"}
	args := make([]interface{}, 0)
	index := 1

	if status := strings.TrimSpace(params.PipelineStatus); status != "" {
		filters = append(filters, fmt.Sprintf("leads.pipeline_status = $%d", index))
		args = append(args, status)
		index++
	}
	if source := strings.TrimSpace(params.SourceChannel); source != "" {
		filters = append(filters, fmt.Sprintf("leads.source_channel = $%d", index))
		args = append(args, source)
		index++
	}
	if campaignID := strings.TrimSpace(params.CampaignID); campaignID != "" {
		filters = append(filters, fmt.Sprintf("leads.campaign_id = $%d::uuid", index))
		args = append(args, campaignID)
		index++
	}
	if assignedTo := strings.TrimSpace(params.AssignedTo); assignedTo != "" {
		filters = append(filters, fmt.Sprintf("leads.assigned_to = $%d::uuid", index))
		args = append(args, assignedTo)
		index++
	}
	if dateFrom := strings.TrimSpace(params.DateFrom); dateFrom != "" {
		filters = append(filters, fmt.Sprintf("leads.created_at::date >= $%d::date", index))
		args = append(args, dateFrom)
		index++
	}
	if dateTo := strings.TrimSpace(params.DateTo); dateTo != "" {
		filters = append(filters, fmt.Sprintf("leads.created_at::date <= $%d::date", index))
		args = append(args, dateTo)
		index++
	}
	if search := strings.TrimSpace(params.Search); search != "" {
		filters = append(filters, fmt.Sprintf("(leads.name ILIKE $%d OR COALESCE(leads.phone, '') ILIKE $%d OR COALESCE(leads.email, '') ILIKE $%d)", index, index, index))
		args = append(args, "%"+search+"%")
		index++
	}

	if params.IdleBefore != nil {
		filters = append(filters, fmt.Sprintf("%s AND %s < $%d", leadOpenSQL, leadLastActivitySQL, index))
		args = append(args, *params.IdleBefore)
		index++
	}

	whereClause := strings.Join(filters, " AND ")

	var total int64
	if err := repository.DB(ctx, r.db).QueryRow(ctx, `SELECT COUNT(*) FROM leads WHERE `+whereClause, args...).Scan(&total); err != nil {
		return nil, 0, err
	}

	offset := (params.Page - 1) * params.PerPage
	query := fmt.Sprintf(`
		SELECT
			leads.id::text,
			leads.name,
			leads.phone,
			leads.email,
			leads.source_channel,
			leads.pipeline_status,
			leads.campaign_id::text,
			campaigns.name,
			leads.assigned_to::text,
			employees.full_name,
			employees.avatar_url,
			leads.notes,
			leads.company_name,
			leads.estimated_value,
			leads.created_by::text,
			users.full_name,
			leads.created_at,
			leads.updated_at,
			`+leadLastActivitySQL+`
		FROM leads
		LEFT JOIN campaigns ON campaigns.id = leads.campaign_id
		LEFT JOIN employees ON employees.id = leads.assigned_to
		LEFT JOIN users ON users.id = leads.created_by
		WHERE %s
		ORDER BY leads.updated_at DESC, leads.created_at DESC
		LIMIT $%d OFFSET $%d
	`, whereClause, index, index+1)
	args = append(args, params.PerPage, offset)

	rows, err := repository.DB(ctx, r.db).Query(ctx, query, args...)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	items := make([]model.Lead, 0)
	for rows.Next() {
		var item model.Lead
		if err := scanLead(rows, &item); err != nil {
			return nil, 0, err
		}
		items = append(items, item)
	}

	return items, total, rows.Err()
}

func (r *LeadsRepository) GetLeadByID(ctx context.Context, leadID string) (model.Lead, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	row := repository.DB(ctx, r.db).QueryRow(ctx, `
		SELECT
			leads.id::text,
			leads.name,
			leads.phone,
			leads.email,
			leads.source_channel,
			leads.pipeline_status,
			leads.campaign_id::text,
			campaigns.name,
			leads.assigned_to::text,
			employees.full_name,
			employees.avatar_url,
			leads.notes,
			leads.company_name,
			leads.estimated_value,
			leads.created_by::text,
			users.full_name,
			leads.created_at,
			leads.updated_at,
			`+leadLastActivitySQL+`
		FROM leads
		LEFT JOIN campaigns ON campaigns.id = leads.campaign_id
		LEFT JOIN employees ON employees.id = leads.assigned_to
		LEFT JOIN users ON users.id = leads.created_by
		WHERE leads.id = $1::uuid
	`, leadID)

	var item model.Lead
	if err := scanLeadRow(row, &item); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return model.Lead{}, ErrLeadNotFound
		}
		return model.Lead{}, err
	}

	return item, nil
}

func (r *LeadsRepository) UpdateLead(ctx context.Context, leadID string, params UpsertLeadParams) (model.Lead, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	if err := r.ensureEmployeeExists(ctx, params.AssignedTo); err != nil {
		return model.Lead{}, err
	}
	if err := r.ensureCampaignExists(ctx, params.CampaignID); err != nil {
		return model.Lead{}, err
	}

	tag, err := repository.DB(ctx, r.db).Exec(ctx, `
		UPDATE leads
		SET
			name = $2,
			phone = NULLIF($3, ''),
			email = NULLIF($4, ''),
			source_channel = $5,
			pipeline_status = $6,
			campaign_id = NULLIF($7, '')::uuid,
			assigned_to = NULLIF($8, '')::uuid,
			notes = NULLIF($9, ''),
			company_name = NULLIF($10, ''),
			estimated_value = $11,
			updated_at = NOW()
		WHERE id = $1::uuid
	`,
		leadID,
		params.Name,
		nullableLeadText(params.Phone),
		nullableLeadText(params.Email),
		params.SourceChannel,
		params.PipelineStatus,
		nullableLeadText(params.CampaignID),
		nullableLeadText(params.AssignedTo),
		nullableLeadText(params.Notes),
		nullableLeadText(params.CompanyName),
		params.EstimatedValue,
	)
	if err != nil {
		return model.Lead{}, err
	}
	if tag.RowsAffected() == 0 {
		return model.Lead{}, ErrLeadNotFound
	}

	return r.GetLeadByID(ctx, leadID)
}

func (r *LeadsRepository) DeleteLead(ctx context.Context, leadID string) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	tag, err := repository.DB(ctx, r.db).Exec(ctx, `DELETE FROM leads WHERE id = $1::uuid`, leadID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrLeadNotFound
	}
	return nil
}

func (r *LeadsRepository) ListPipeline(ctx context.Context) ([]model.LeadPipelineColumn, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	rows, err := repository.DB(ctx, r.db).Query(ctx, `
		SELECT
			leads.id::text,
			leads.name,
			leads.phone,
			leads.email,
			leads.source_channel,
			leads.pipeline_status,
			leads.campaign_id::text,
			campaigns.name,
			leads.assigned_to::text,
			employees.full_name,
			employees.avatar_url,
			leads.notes,
			leads.company_name,
			leads.estimated_value,
			leads.created_by::text,
			users.full_name,
			leads.created_at,
			leads.updated_at,
			`+leadLastActivitySQL+`
		FROM leads
		LEFT JOIN campaigns ON campaigns.id = leads.campaign_id
		LEFT JOIN employees ON employees.id = leads.assigned_to
		LEFT JOIN users ON users.id = leads.created_by
		ORDER BY leads.updated_at DESC, leads.created_at DESC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	columns := make([]model.LeadPipelineColumn, 0, len(leadStatuses))
	columnMap := make(map[string]*model.LeadPipelineColumn, len(leadStatuses))
	for _, status := range leadStatuses {
		column := model.LeadPipelineColumn{
			Status: status.Key,
			Label:  status.Label,
			Leads:  []model.Lead{},
		}
		columns = append(columns, column)
		columnMap[status.Key] = &columns[len(columns)-1]
	}

	for rows.Next() {
		var item model.Lead
		if err := scanLead(rows, &item); err != nil {
			return nil, err
		}
		column, ok := columnMap[item.PipelineStatus]
		if !ok {
			continue
		}
		column.Leads = append(column.Leads, item)
	}

	return columns, rows.Err()
}

func (r *LeadsRepository) MoveLeadStatus(ctx context.Context, leadID string, status string, actorID string) (model.Lead, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	tx, err := repository.DB(ctx, r.db).Begin(ctx)
	if err != nil {
		return model.Lead{}, err
	}
	defer func() {
		if err != nil {
			_ = tx.Rollback(ctx)
		}
	}()

	var oldStatus string
	if err = tx.QueryRow(ctx, `SELECT pipeline_status FROM leads WHERE id = $1::uuid`, leadID).Scan(&oldStatus); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return model.Lead{}, ErrLeadNotFound
		}
		return model.Lead{}, err
	}

	if _, err = tx.Exec(ctx, `UPDATE leads SET pipeline_status = $2, updated_at = NOW() WHERE id = $1::uuid`, leadID, status); err != nil {
		return model.Lead{}, err
	}

	oldStatusCopy := oldStatus
	newStatusCopy := status
	if err = r.createActivityWithinTx(ctx, tx, CreateLeadActivityParams{
		LeadID:       leadID,
		ActivityType: "status_change",
		Description:  fmt.Sprintf("Lead moved from %s to %s", labelForLeadStatus(oldStatus), labelForLeadStatus(status)),
		OldStatus:    &oldStatusCopy,
		NewStatus:    &newStatusCopy,
		CreatedBy:    actorID,
	}); err != nil {
		return model.Lead{}, err
	}

	if err = tx.Commit(ctx); err != nil {
		return model.Lead{}, err
	}

	return r.GetLeadByID(ctx, leadID)
}

func (r *LeadsRepository) ListActivities(ctx context.Context, leadID string) ([]model.LeadActivity, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	if _, err := r.GetLeadByID(ctx, leadID); err != nil {
		return nil, err
	}

	rows, err := repository.DB(ctx, r.db).Query(ctx, `
		SELECT
			lead_activities.id::text,
			lead_activities.lead_id::text,
			lead_activities.activity_type,
			lead_activities.description,
			lead_activities.old_status,
			lead_activities.new_status,
			lead_activities.created_by::text,
			users.full_name,
			lead_activities.created_at
		FROM lead_activities
		LEFT JOIN users ON users.id = lead_activities.created_by
		WHERE lead_activities.lead_id = $1::uuid
		ORDER BY lead_activities.created_at DESC
	`, leadID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]model.LeadActivity, 0)
	for rows.Next() {
		var item model.LeadActivity
		if err := rows.Scan(
			&item.ID,
			&item.LeadID,
			&item.ActivityType,
			&item.Description,
			&item.OldStatus,
			&item.NewStatus,
			&item.CreatedBy,
			&item.CreatedByName,
			&item.CreatedAt,
		); err != nil {
			return nil, err
		}
		items = append(items, item)
	}

	return items, rows.Err()
}

func (r *LeadsRepository) CreateActivity(ctx context.Context, params CreateLeadActivityParams) (model.LeadActivity, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	if _, err := r.GetLeadByID(ctx, params.LeadID); err != nil {
		return model.LeadActivity{}, err
	}

	var item model.LeadActivity
	err := repository.DB(ctx, r.db).QueryRow(ctx, `
		INSERT INTO lead_activities (lead_id, activity_type, description, old_status, new_status, created_by)
		VALUES ($1::uuid, $2, $3, $4, $5, $6::uuid)
		RETURNING id::text, lead_id::text, activity_type, description, old_status, new_status, created_by::text, created_at
	`,
		params.LeadID,
		params.ActivityType,
		params.Description,
		nullableLeadText(params.OldStatus),
		nullableLeadText(params.NewStatus),
		params.CreatedBy,
	).Scan(
		&item.ID,
		&item.LeadID,
		&item.ActivityType,
		&item.Description,
		&item.OldStatus,
		&item.NewStatus,
		&item.CreatedBy,
		&item.CreatedAt,
	)
	if err != nil {
		return model.LeadActivity{}, err
	}

	if err := repository.DB(ctx, r.db).QueryRow(ctx, `SELECT full_name FROM users WHERE id = $1::uuid`, item.CreatedBy).Scan(&item.CreatedByName); err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return model.LeadActivity{}, err
	}

	return item, nil
}

func (r *LeadsRepository) Summary(ctx context.Context) (model.LeadSummary, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	rows, err := repository.DB(ctx, r.db).Query(ctx, `
		SELECT pipeline_status, COUNT(*)::bigint, COALESCE(SUM(estimated_value), 0)::bigint
		FROM leads
		GROUP BY pipeline_status
	`)
	if err != nil {
		return model.LeadSummary{}, err
	}
	defer rows.Close()

	byStatusMap := make(map[string]model.LeadSummaryRow, len(leadStatuses))
	for _, status := range leadStatuses {
		byStatusMap[status.Key] = model.LeadSummaryRow{
			Status: status.Key,
			Label:  status.Label,
		}
	}

	var totalLeads int64
	var wonLeads int64

	for rows.Next() {
		var status string
		var count int64
		var estimatedValue int64
		if err := rows.Scan(&status, &count, &estimatedValue); err != nil {
			return model.LeadSummary{}, err
		}
		row := byStatusMap[status]
		row.LeadCount = count
		row.EstimatedValue = estimatedValue
		byStatusMap[status] = row
		totalLeads += count
		if status == "won" {
			wonLeads += count
		}
	}
	if err := rows.Err(); err != nil {
		return model.LeadSummary{}, err
	}

	items := make([]model.LeadSummaryRow, 0, len(leadStatuses))
	for _, status := range leadStatuses {
		items = append(items, byStatusMap[status.Key])
	}

	conversionRate := 0.0
	if totalLeads > 0 {
		conversionRate = float64(wonLeads) / float64(totalLeads) * 100
	}

	return model.LeadSummary{
		TotalLeads:     totalLeads,
		WonLeads:       wonLeads,
		ConversionRate: conversionRate,
		ByStatus:       items,
	}, nil
}

func (r *LeadsRepository) createActivityWithinTx(ctx context.Context, tx pgx.Tx, params CreateLeadActivityParams) error {
	_, err := tx.Exec(ctx, `
		INSERT INTO lead_activities (lead_id, activity_type, description, old_status, new_status, created_by)
		VALUES ($1::uuid, $2, $3, $4, $5, $6::uuid)
	`,
		params.LeadID,
		params.ActivityType,
		params.Description,
		nullableLeadText(params.OldStatus),
		nullableLeadText(params.NewStatus),
		params.CreatedBy,
	)
	return err
}

func (r *LeadsRepository) ensureEmployeeExists(ctx context.Context, employeeID *string) error {
	if employeeID == nil || strings.TrimSpace(*employeeID) == "" {
		return nil
	}

	var exists bool
	if err := repository.DB(ctx, r.db).QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM employees WHERE id = $1::uuid)`, strings.TrimSpace(*employeeID)).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		return ErrLeadAssignedUserMissing
	}

	return nil
}

func (r *LeadsRepository) ensureCampaignExists(ctx context.Context, campaignID *string) error {
	if campaignID == nil || strings.TrimSpace(*campaignID) == "" {
		return nil
	}

	var exists bool
	if err := repository.DB(ctx, r.db).QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM campaigns WHERE id = $1::uuid)`, strings.TrimSpace(*campaignID)).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		return ErrLeadCampaignMissing
	}

	return nil
}

func scanLead(rows pgx.Rows, item *model.Lead) error {
	return rows.Scan(
		&item.ID,
		&item.Name,
		&item.Phone,
		&item.Email,
		&item.SourceChannel,
		&item.PipelineStatus,
		&item.CampaignID,
		&item.CampaignName,
		&item.AssignedTo,
		&item.AssignedToName,
		&item.AssignedToAvatar,
		&item.Notes,
		&item.CompanyName,
		&item.EstimatedValue,
		&item.CreatedBy,
		&item.CreatedByName,
		&item.CreatedAt,
		&item.UpdatedAt,
		&item.LastActivityAt,
	)
}

func scanLeadRow(row pgx.Row, item *model.Lead) error {
	return row.Scan(
		&item.ID,
		&item.Name,
		&item.Phone,
		&item.Email,
		&item.SourceChannel,
		&item.PipelineStatus,
		&item.CampaignID,
		&item.CampaignName,
		&item.AssignedTo,
		&item.AssignedToName,
		&item.AssignedToAvatar,
		&item.Notes,
		&item.CompanyName,
		&item.EstimatedValue,
		&item.CreatedBy,
		&item.CreatedByName,
		&item.CreatedAt,
		&item.UpdatedAt,
		&item.LastActivityAt,
	)
}

func nullableLeadText(value *string) interface{} {
	if value == nil {
		return nil
	}
	trimmed := strings.TrimSpace(*value)
	if trimmed == "" {
		return nil
	}
	return trimmed
}

type leadStatusOption struct {
	Key   string
	Label string
}

// The order here is the order of the board, the summary and the chart.
var leadStatuses = []leadStatusOption{
	{Key: "new", Label: "New"},
	{Key: "contacted", Label: "Contacted"},
	{Key: "follow_up", Label: "Follow Up"},
	{Key: "initial_meeting", Label: "Initial Meeting"},
	{Key: "proposal", Label: "Proposal"},
	{Key: "qualified", Label: "Qualified"},
	{Key: "negotiation", Label: "Negotiation"},
	{Key: "won", Label: "Won"},
	{Key: "lost", Label: "Lost"},
}

func labelForLeadStatus(status string) string {
	for _, item := range leadStatuses {
		if item.Key == status {
			return item.Label
		}
	}
	return status
}

func nullableLeadJSON(value []byte) any {
	if len(value) == 0 {
		return nil
	}
	return string(value)
}

// ResolveIntakeOwnerID picks the user recorded as created_by on leads that
// arrive without a signed-in user (the public website form): the oldest active
// super admin, else the oldest active user allowed to create leads. Returns ""
// when the tenant has neither.
func (r *LeadsRepository) ResolveIntakeOwnerID(ctx context.Context) (string, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	var userID string
	err := repository.DB(ctx, r.db).QueryRow(ctx, `
		SELECT users.id::text
		FROM users
		WHERE users.is_active = TRUE
			AND (
				users.is_super_admin = TRUE
				OR EXISTS (
					SELECT 1
					FROM user_module_roles
					JOIN roles ON roles.id = user_module_roles.role_id AND roles.is_active = TRUE
					JOIN role_permissions ON role_permissions.role_id = roles.id
					JOIN permissions ON permissions.id = role_permissions.permission_id
					WHERE user_module_roles.user_id = users.id
						AND role_permissions.permission_id = 'marketing:leads:create'
						AND permissions.module_id = user_module_roles.module_id
				)
			)
		ORDER BY users.is_super_admin DESC, users.created_at ASC
		LIMIT 1
	`).Scan(&userID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return userID, err
}

// IdleLead is an open lead nobody touched for a while.
type IdleLead struct {
	ID             string
	Name           string
	CompanyName    *string
	LastActivityAt time.Time
	// OwnerUserID is the account of the assigned employee, when there is one.
	OwnerUserID *string
	Status      string
}

// ListLeadsToRemind returns open leads untouched since idleBefore that had no
// reminder since then, the longest idle first.
func (r *LeadsRepository) ListLeadsToRemind(ctx context.Context, idleBefore time.Time) ([]IdleLead, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	rows, err := repository.DB(ctx, r.db).Query(ctx, `
		SELECT id, name, company_name, last_activity_at, owner_user_id
		FROM (
			SELECT leads.id::text AS id, leads.name, leads.company_name, `+leadLastActivitySQL+` AS last_activity_at,
				users.id::text AS owner_user_id, leads.follow_up_reminded_at
			FROM leads
			LEFT JOIN employees ON employees.id = leads.assigned_to
			LEFT JOIN users ON users.id = employees.user_id AND users.is_active
			WHERE `+leadOpenSQL+`
		) AS open_leads
		WHERE last_activity_at < $1
			AND (follow_up_reminded_at IS NULL OR follow_up_reminded_at < $1)
		ORDER BY last_activity_at, id
	`, idleBefore)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]IdleLead, 0)
	for rows.Next() {
		var item IdleLead
		if err := rows.Scan(&item.ID, &item.Name, &item.CompanyName, &item.LastActivityAt, &item.OwnerUserID); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

// ListIdleLeadsOf returns a person's open leads untouched since idleBefore,
// the longest idle first, with how many there are in all.
func (r *LeadsRepository) ListIdleLeadsOf(ctx context.Context, userID string, idleBefore time.Time, limit int) ([]IdleLead, int, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	rows, err := repository.DB(ctx, r.db).Query(ctx, `
		SELECT id, name, company_name, pipeline_status, last_activity_at, COUNT(*) OVER ()
		FROM (
			SELECT leads.id::text AS id, leads.name, leads.company_name, leads.pipeline_status, `+leadLastActivitySQL+` AS last_activity_at
			FROM leads
			JOIN employees ON employees.id = leads.assigned_to
			WHERE employees.user_id = $1::uuid AND `+leadOpenSQL+`
		) AS own_leads
		WHERE last_activity_at < $2
		ORDER BY last_activity_at, id
		LIMIT $3
	`, userID, idleBefore, limit)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	total := 0
	items := make([]IdleLead, 0, limit)
	for rows.Next() {
		item := IdleLead{OwnerUserID: &userID}
		if err := rows.Scan(&item.ID, &item.Name, &item.CompanyName, &item.Status, &item.LastActivityAt, &total); err != nil {
			return nil, 0, err
		}
		items = append(items, item)
	}
	return items, total, rows.Err()
}

func (r *LeadsRepository) CountUnassignedIdleLeads(ctx context.Context, idleBefore time.Time) (int, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	var count int
	err := repository.DB(ctx, r.db).QueryRow(ctx, `
		SELECT COUNT(*) FROM leads
		WHERE leads.assigned_to IS NULL AND `+leadOpenSQL+` AND `+leadLastActivitySQL+` < $1
	`, idleBefore).Scan(&count)
	return count, err
}

// MarkLeadsReminded leaves updated_at alone: a reminder is not a follow-up.
func (r *LeadsRepository) MarkLeadsReminded(ctx context.Context, leadIDs []string, at time.Time) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	_, err := repository.DB(ctx, r.db).Exec(ctx, `UPDATE leads SET follow_up_reminded_at = $2 WHERE id = ANY($1::uuid[])`, leadIDs, at)
	return err
}
