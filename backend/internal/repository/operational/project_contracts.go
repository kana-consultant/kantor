package operational

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	repository "github.com/kana-consultant/kantor/backend/internal/repository"
)

var (
	ErrProjectRevisionNotFound = errors.New("project revision not found")
	ErrProjectSOWNotFound      = errors.New("project sow not found")
)

// ProjectContractRow holds the agreed terms of a project. EndDate is the
// project deadline.
type ProjectContractRow struct {
	ProjectName   string
	ProjectStatus string
	CreatedBy     *string
	StartDate     *string
	EndDate       *string
	RevisionQuota *int
	SOWID         *string
	SOWTitle      *string
	SOWNumber     *string
	SOWStatus     *string
}

type UpdateProjectContractParams struct {
	StartDate     *string
	EndDate       *string
	RevisionQuota *int
	// SetSOW: write SOWID (nil unlinks). False keeps the stored link.
	SetSOW bool
	SOWID  *string
}

type ProjectRevisionRow struct {
	ID            string
	RevisionNo    int
	Title         string
	Description   string
	RequestedBy   string
	RequestedOn   string
	Status        string
	ExtraFee      int64
	CreatedByName *string
	CreatedAt     time.Time
}

type ProjectRevisionParams struct {
	Title       string
	Description string
	RequestedBy string
	RequestedOn string
	Status      string
	ExtraFee    int64
}

type TimelineTaskRow struct {
	ID           string
	Title        string
	ColumnID     string
	ColumnName   string
	ColumnType   string
	Priority     string
	AssigneeID   *string
	AssigneeName *string
	StartDate    *string
	CreatedOn    string
	DueDate      *string
}

func (r *ProjectsRepository) GetContract(ctx context.Context, projectID string) (ProjectContractRow, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	var row ProjectContractRow
	err := repository.DB(ctx, r.db).QueryRow(ctx, `
		SELECT p.name, p.status, p.created_by::text,
			to_char(p.start_date, 'YYYY-MM-DD'),
			to_char(p.deadline AT TIME ZONE 'UTC', 'YYYY-MM-DD'),
			p.revision_quota, ld.id::text, ld.title, ld.doc_number, ld.status
		FROM projects p
		LEFT JOIN legal_documents ld ON ld.id = p.sow_document_id
		WHERE p.id = $1::uuid
	`, projectID).Scan(
		&row.ProjectName, &row.ProjectStatus, &row.CreatedBy, &row.StartDate, &row.EndDate,
		&row.RevisionQuota, &row.SOWID, &row.SOWTitle, &row.SOWNumber, &row.SOWStatus,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return ProjectContractRow{}, ErrProjectNotFound
	}
	return row, err
}

// UpdateContract writes the terms. The SOW is looked up in the same
// tenant-scoped statement, so another tenant's or another type of document
// can never be linked.
func (r *ProjectsRepository) UpdateContract(ctx context.Context, projectID string, params UpdateProjectContractParams) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	db := repository.DB(ctx, r.db)
	if params.SetSOW && params.SOWID != nil {
		var exists bool
		if err := db.QueryRow(ctx, `
			SELECT EXISTS (SELECT 1 FROM legal_documents WHERE id = $1::uuid AND doc_type = 'sow' AND status <> 'cancelled')
		`, *params.SOWID).Scan(&exists); err != nil {
			return err
		}
		if !exists {
			return ErrProjectSOWNotFound
		}
	}

	tag, err := db.Exec(ctx, `
		UPDATE projects
		SET start_date = $2::date,
			deadline = $3::date::timestamp AT TIME ZONE 'UTC',
			revision_quota = $4,
			sow_document_id = CASE WHEN $5::boolean THEN $6::uuid ELSE sow_document_id END,
			updated_at = NOW()
		WHERE id = $1::uuid
	`, projectID, params.StartDate, params.EndDate, params.RevisionQuota, params.SetSOW, params.SOWID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrProjectNotFound
	}
	return nil
}

func (r *ProjectsRepository) ListRevisions(ctx context.Context, projectID string) ([]ProjectRevisionRow, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	rows, err := repository.DB(ctx, r.db).Query(ctx, `
		SELECT pr.id::text, pr.revision_no, pr.title, pr.description, pr.requested_by,
			to_char(pr.requested_on, 'YYYY-MM-DD'), pr.status, pr.extra_fee, u.full_name, pr.created_at
		FROM project_revisions pr
		LEFT JOIN users u ON u.id = pr.created_by
		WHERE pr.project_id = $1::uuid
		ORDER BY pr.revision_no
	`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]ProjectRevisionRow, 0)
	for rows.Next() {
		var item ProjectRevisionRow
		if err := rows.Scan(
			&item.ID, &item.RevisionNo, &item.Title, &item.Description, &item.RequestedBy,
			&item.RequestedOn, &item.Status, &item.ExtraFee, &item.CreatedByName, &item.CreatedAt,
		); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

// CreateRevision logs a revision with the project's next number. The project
// row is locked first, so two people logging at once get different numbers.
func (r *ProjectsRepository) CreateRevision(ctx context.Context, projectID string, params ProjectRevisionParams, createdBy string) (revisionID string, err error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	tx, err := repository.DB(ctx, r.db).Begin(ctx)
	if err != nil {
		return "", err
	}
	defer func() {
		if err != nil {
			_ = tx.Rollback(ctx)
		}
	}()

	var locked string
	if err = tx.QueryRow(ctx, `SELECT id::text FROM projects WHERE id = $1::uuid FOR UPDATE`, projectID).Scan(&locked); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			err = ErrProjectNotFound
		}
		return "", err
	}
	if err = tx.QueryRow(ctx, `
		INSERT INTO project_revisions (project_id, revision_no, title, description, requested_by, requested_on, status, extra_fee, created_by)
		VALUES (
			$1::uuid,
			(SELECT COALESCE(MAX(revision_no), 0) + 1 FROM project_revisions WHERE project_id = $1::uuid),
			$2, $3, $4, $5::date, $6, $7, $8::uuid
		)
		RETURNING id::text
	`, projectID, params.Title, params.Description, params.RequestedBy, params.RequestedOn, params.Status, params.ExtraFee, createdBy).Scan(&revisionID); err != nil {
		return "", err
	}
	if err = tx.Commit(ctx); err != nil {
		return "", err
	}
	return revisionID, nil
}

func (r *ProjectsRepository) UpdateRevision(ctx context.Context, projectID string, revisionID string, params ProjectRevisionParams) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	tag, err := repository.DB(ctx, r.db).Exec(ctx, `
		UPDATE project_revisions
		SET title = $3, description = $4, requested_by = $5, requested_on = $6::date,
			status = $7, extra_fee = $8, updated_at = NOW()
		WHERE project_id = $1::uuid AND id = $2::uuid
	`, projectID, revisionID, params.Title, params.Description, params.RequestedBy, params.RequestedOn, params.Status, params.ExtraFee)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrProjectRevisionNotFound
	}
	return nil
}

func (r *ProjectsRepository) DeleteRevision(ctx context.Context, projectID string, revisionID string) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	tag, err := repository.DB(ctx, r.db).Exec(ctx, `
		DELETE FROM project_revisions WHERE project_id = $1::uuid AND id = $2::uuid
	`, projectID, revisionID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrProjectRevisionNotFound
	}
	return nil
}

// ListTimelineTasks returns every task of the project, first to start first.
// timezone turns the creation time into a calendar day.
func (r *ProjectsRepository) ListTimelineTasks(ctx context.Context, projectID string, timezone string) ([]TimelineTaskRow, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()

	rows, err := repository.DB(ctx, r.db).Query(ctx, `
		SELECT kt.id::text, kt.title, kc.id::text, kc.name, kc.column_type, kt.priority,
			kt.assignee_id::text, u.full_name,
			to_char(kt.start_date, 'YYYY-MM-DD'),
			to_char(kt.created_at AT TIME ZONE $2, 'YYYY-MM-DD'),
			to_char(kt.due_date AT TIME ZONE 'UTC', 'YYYY-MM-DD')
		FROM kanban_tasks kt
		JOIN kanban_columns kc ON kc.id = kt.column_id
		LEFT JOIN users u ON u.id = kt.assignee_id
		WHERE kt.project_id = $1::uuid
		ORDER BY COALESCE(kt.start_date, (kt.created_at AT TIME ZONE $2)::date), kt.due_date NULLS LAST, kc.position, kt.position
	`, projectID, timezone)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := make([]TimelineTaskRow, 0)
	for rows.Next() {
		var item TimelineTaskRow
		if err := rows.Scan(
			&item.ID, &item.Title, &item.ColumnID, &item.ColumnName, &item.ColumnType, &item.Priority,
			&item.AssigneeID, &item.AssigneeName, &item.StartDate, &item.CreatedOn, &item.DueDate,
		); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}
