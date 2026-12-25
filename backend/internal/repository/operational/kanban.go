package operational

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/kana-consultant/kantor/backend/internal/model"
	repository "github.com/kana-consultant/kantor/backend/internal/repository"
)

var (
	ErrKanbanColumnNotFound = errors.New("kanban column not found")
	ErrKanbanTaskNotFound   = errors.New("kanban task not found")
)

const (
	defaultKanbanTaskLimit = 20
	maxKanbanTaskLimit     = 100

	KanbanTaskLimitAll = -1
)

type ListKanbanTasksFilter struct {
	Search     string
	ColumnID   string
	AssigneeID string
	Priority   string
	Label      string
	DueDate    string
	Limit      int
	Offset     int
}

type KanbanRepository struct {
	db repository.DBTX
}

type CreateKanbanColumnParams struct {
	Name     string
	Color    *string
	Position *int
}

type UpdateKanbanColumnParams struct {
	Name  string
	Color *string
}

type CreateKanbanTaskParams struct {
	ColumnID    string
	Title       string
	Description *string
	AssigneeID  *string
	StartDate   *string
	DueDate     *string
	Priority    string
	Label       *string
	AssignedVia string
	CreatedBy   string
}

type UpdateKanbanTaskParams struct {
	Title       string
	Description *string
	AssigneeID  *string
	// StartDate: nil keeps the stored value, "" clears it. Clients that do
	// not know the field must not wipe it.
	StartDate   *string
	DueDate     *string
	Priority    string
	Label       *string
	AssignedVia string
}

type queryRowExecutor interface {
	QueryRow(ctx context.Context, sql string, args ...interface{}) pgx.Row
}

type KanbanSnapshot struct {
	Columns []model.KanbanColumn `json:"columns"`
	Tasks   []model.KanbanTask   `json:"tasks"`
}

type kanbanColumnSeed struct {
	Name       string
	Color      string
	ColumnType string
}

func NewKanbanRepository(db repository.DBTX) *KanbanRepository {
	return &KanbanRepository{db: db}
}

// WithTx runs fn inside a transaction bound to the request's tenant-scoped
// connection, so every repository call made with the passed context (task write
// + custom-field replace) participates in the same transaction and commits or
// rolls back together.
func (r *KanbanRepository) WithTx(ctx context.Context, fn func(context.Context) error) error {
	tx, err := repository.DB(ctx, r.db).Begin(ctx)
	if err != nil {
		return err
	}

	if err := fn(repository.WithConn(ctx, tx)); err != nil {
		_ = tx.Rollback(ctx)
		return err
	}

	return tx.Commit(ctx)
}

func (r *KanbanRepository) CreateDefaultColumns(ctx context.Context, projectID string) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()
	defaults := defaultKanbanColumns()

	db := repository.DB(ctx, r.db)
	if tx, ok := db.(pgx.Tx); ok {
		return r.insertDefaultColumns(ctx, tx, projectID, defaults)
	}

	tx, err := db.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			_ = tx.Rollback(ctx)
		}
	}()

	if err = r.insertDefaultColumns(ctx, tx, projectID, defaults); err != nil {
		return err
	}

	return tx.Commit(ctx)
}

func (r *KanbanRepository) ListColumns(ctx context.Context, projectID string) ([]model.KanbanColumn, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()
	rows, err := repository.DB(ctx, r.db).Query(ctx, `
		SELECT id::text, project_id::text, name, column_type, position, color, created_at
		FROM kanban_columns
		WHERE project_id = $1::uuid
		ORDER BY position ASC, created_at ASC
	`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	columns := make([]model.KanbanColumn, 0)
	for rows.Next() {
		var column model.KanbanColumn
		if err := rows.Scan(
			&column.ID,
			&column.ProjectID,
			&column.Name,
			&column.ColumnType,
			&column.Position,
			&column.Color,
			&column.CreatedAt,
		); err != nil {
			return nil, err
		}
		columns = append(columns, column)
	}

	return columns, rows.Err()
}

func (r *KanbanRepository) CreateColumn(ctx context.Context, projectID string, params CreateKanbanColumnParams) (model.KanbanColumn, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()
	tx, err := repository.DB(ctx, r.db).Begin(ctx)
	if err != nil {
		return model.KanbanColumn{}, err
	}
	defer func() {
		if err != nil {
			_ = tx.Rollback(ctx)
		}
	}()

	position, err := r.resolveColumnInsertPosition(ctx, tx, projectID, params.Position)
	if err != nil {
		return model.KanbanColumn{}, err
	}

	if _, err = tx.Exec(
		ctx,
		`UPDATE kanban_columns SET position = position + 1 WHERE project_id = $1::uuid AND position >= $2`,
		projectID,
		position,
	); err != nil {
		return model.KanbanColumn{}, err
	}

	var column model.KanbanColumn
	err = tx.QueryRow(
		ctx,
		`
			INSERT INTO kanban_columns (project_id, name, column_type, position, color)
			VALUES ($1::uuid, $2, $3, $4, NULLIF($5, ''))
			RETURNING id::text, project_id::text, name, column_type, position, color, created_at
		`,
		projectID,
		params.Name,
		model.KanbanColumnTypeCustom,
		position,
		nullableText(params.Color),
	).Scan(
		&column.ID,
		&column.ProjectID,
		&column.Name,
		&column.ColumnType,
		&column.Position,
		&column.Color,
		&column.CreatedAt,
	)
	if err != nil {
		return model.KanbanColumn{}, err
	}

	if err = tx.Commit(ctx); err != nil {
		return model.KanbanColumn{}, err
	}

	return column, nil
}

func (r *KanbanRepository) UpdateColumn(ctx context.Context, projectID string, columnID string, params UpdateKanbanColumnParams) (model.KanbanColumn, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()
	var column model.KanbanColumn
	err := repository.DB(ctx, r.db).QueryRow(
		ctx,
		`
			UPDATE kanban_columns
			SET name = $3, color = NULLIF($4, '')
			WHERE project_id = $1::uuid AND id = $2::uuid
			RETURNING id::text, project_id::text, name, column_type, position, color, created_at
		`,
		projectID,
		columnID,
		params.Name,
		nullableText(params.Color),
	).Scan(
		&column.ID,
		&column.ProjectID,
		&column.Name,
		&column.ColumnType,
		&column.Position,
		&column.Color,
		&column.CreatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return model.KanbanColumn{}, ErrKanbanColumnNotFound
		}

		return model.KanbanColumn{}, err
	}

	return column, nil
}

func (r *KanbanRepository) DeleteColumn(ctx context.Context, projectID string, columnID string) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()
	tx, err := repository.DB(ctx, r.db).Begin(ctx)
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			_ = tx.Rollback(ctx)
		}
	}()

	var position int
	err = tx.QueryRow(
		ctx,
		`DELETE FROM kanban_columns WHERE project_id = $1::uuid AND id = $2::uuid RETURNING position`,
		projectID,
		columnID,
	).Scan(&position)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrKanbanColumnNotFound
		}

		return err
	}

	if _, err = tx.Exec(
		ctx,
		`UPDATE kanban_columns SET position = position - 1 WHERE project_id = $1::uuid AND position > $2`,
		projectID,
		position,
	); err != nil {
		return err
	}

	return tx.Commit(ctx)
}

func (r *KanbanRepository) ReorderColumns(ctx context.Context, projectID string, columnIDs []string) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()
	tx, err := repository.DB(ctx, r.db).Begin(ctx)
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			_ = tx.Rollback(ctx)
		}
	}()

	var count int
	if err = tx.QueryRow(ctx, `SELECT COUNT(*) FROM kanban_columns WHERE project_id = $1::uuid`, projectID).Scan(&count); err != nil {
		return err
	}

	if count != len(columnIDs) {
		return fmt.Errorf("column reorder payload must contain every project column")
	}

	seen := make(map[string]struct{}, len(columnIDs))
	for index, columnID := range columnIDs {
		if _, exists := seen[columnID]; exists {
			return fmt.Errorf("column reorder payload contains duplicate column ids")
		}
		seen[columnID] = struct{}{}

		commandTag, execErr := tx.Exec(
			ctx,
			`UPDATE kanban_columns SET position = $3 WHERE project_id = $1::uuid AND id = $2::uuid`,
			projectID,
			columnID,
			-(index + 1),
		)
		if execErr != nil {
			return execErr
		}

		if commandTag.RowsAffected() == 0 {
			return ErrKanbanColumnNotFound
		}
	}

	for index, columnID := range columnIDs {
		commandTag, execErr := tx.Exec(
			ctx,
			`UPDATE kanban_columns SET position = $3 WHERE project_id = $1::uuid AND id = $2::uuid`,
			projectID,
			columnID,
			index+1,
		)
		if execErr != nil {
			return execErr
		}
		if commandTag.RowsAffected() == 0 {
			return ErrKanbanColumnNotFound
		}
	}

	return tx.Commit(ctx)
}

func (r *KanbanRepository) ListTasks(ctx context.Context, projectID string) ([]model.KanbanTask, error) {
	return r.ListTasksFiltered(ctx, projectID, ListKanbanTasksFilter{Limit: KanbanTaskLimitAll})
}

func (r *KanbanRepository) ListTasksFiltered(ctx context.Context, projectID string, filter ListKanbanTasksFilter) ([]model.KanbanTask, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()
	search := escapeLikePattern(strings.TrimSpace(filter.Search))
	columnID := strings.TrimSpace(filter.ColumnID)
	limit := filter.Limit
	switch {
	case limit == KanbanTaskLimitAll:
		limit = 0
	case limit <= 0:
		limit = defaultKanbanTaskLimit
	case limit > maxKanbanTaskLimit:
		limit = maxKanbanTaskLimit
	}
	offset := filter.Offset
	if offset < 0 {
		offset = 0
	}
	rows, err := repository.DB(ctx, r.db).Query(ctx, `
		SELECT
			kanban_tasks.id::text,
			kanban_tasks.column_id::text,
			kanban_tasks.project_id::text,
			kanban_tasks.title,
			kanban_tasks.description,
			kanban_tasks.assignee_id::text,
			users.full_name,
			users.avatar_url,
			to_char(kanban_tasks.start_date, 'YYYY-MM-DD'),
			kanban_tasks.due_date,
			kanban_tasks.priority,
			kanban_tasks.label,
			kanban_tasks.assigned_via,
			kanban_tasks.position,
			kanban_tasks.created_by::text,
			kanban_tasks.created_at,
			kanban_tasks.updated_at
		FROM kanban_tasks
		LEFT JOIN users ON users.id = kanban_tasks.assignee_id
		WHERE kanban_tasks.project_id = $1::uuid
		  AND ($2 = '' OR kanban_tasks.column_id = $2::uuid)
		  AND ($5 = '' OR kanban_tasks.assignee_id = $5::uuid)
		  AND ($6 = '' OR kanban_tasks.priority = $6)
		  AND ($7 = '' OR kanban_tasks.label ILIKE '%' || $7 || '%' ESCAPE '\')
		  AND ($8 = '' OR kanban_tasks.due_date::date = $8::date)
		  AND (
			$9 = ''
			OR kanban_tasks.id IN (
				SELECT id
				FROM kanban_tasks
				WHERE project_id = $1::uuid AND title ILIKE '%' || $9 || '%' ESCAPE '\'
				UNION
				SELECT id
				FROM kanban_tasks
				WHERE project_id = $1::uuid AND description ILIKE '%' || $9 || '%' ESCAPE '\'
			)
		  )
		ORDER BY kanban_tasks.column_id, kanban_tasks.position ASC, kanban_tasks.created_at ASC, kanban_tasks.id ASC
		LIMIT NULLIF($3, 0) OFFSET $4
	`, projectID, columnID, limit, offset,
		strings.TrimSpace(filter.AssigneeID),
		strings.TrimSpace(filter.Priority),
		escapeLikePattern(strings.TrimSpace(filter.Label)),
		strings.TrimSpace(filter.DueDate),
		search,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	tasks := make([]model.KanbanTask, 0)
	for rows.Next() {
		var task model.KanbanTask
		if err := rows.Scan(
			&task.ID,
			&task.ColumnID,
			&task.ProjectID,
			&task.Title,
			&task.Description,
			&task.AssigneeID,
			&task.AssigneeName,
			&task.AvatarURL,
			&task.StartDate,
			&task.DueDate,
			&task.Priority,
			&task.Label,
			&task.AssignedVia,
			&task.Position,
			&task.CreatedBy,
			&task.CreatedAt,
			&task.UpdatedAt,
		); err != nil {
			return nil, err
		}
		task.AssigneeID = normalizeOptionalString(task.AssigneeID)
		task.AssigneeName = normalizeOptionalString(task.AssigneeName)
		task.AvatarURL = normalizeOptionalString(task.AvatarURL)
		tasks = append(tasks, task)
	}

	return tasks, rows.Err()
}

// AssignedTaskRow is a raw scan of a task assigned to a user, across projects.
type AssignedTaskRow struct {
	TaskID      string
	Title       string
	ProjectID   string
	ProjectName string
	ColumnName  string
	ColumnType  string
	StartDate   string
	DueDate     string
	Priority    string
}

func (r *KanbanRepository) ListTasksAssignedTo(ctx context.Context, userID string) ([]AssignedTaskRow, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()
	rows, err := repository.DB(ctx, r.db).Query(ctx, `
		SELECT kt.id::text, kt.title, p.id::text, p.name,
			kc.name, kc.column_type,
			COALESCE(to_char(kt.start_date, 'YYYY-MM-DD'), ''),
			COALESCE(to_char(kt.due_date AT TIME ZONE 'UTC', 'YYYY-MM-DD'), ''), kt.priority
		FROM kanban_tasks kt
		JOIN kanban_columns kc ON kc.id = kt.column_id
		JOIN projects p ON p.id = kt.project_id
		WHERE kt.assignee_id = $1::uuid
		ORDER BY kt.due_date ASC NULLS LAST, kt.priority DESC, kt.created_at ASC
	`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	tasks := make([]AssignedTaskRow, 0)
	for rows.Next() {
		var task AssignedTaskRow
		if err := rows.Scan(
			&task.TaskID,
			&task.Title,
			&task.ProjectID,
			&task.ProjectName,
			&task.ColumnName,
			&task.ColumnType,
			&task.StartDate,
			&task.DueDate,
			&task.Priority,
		); err != nil {
			return nil, err
		}
		tasks = append(tasks, task)
	}

	return tasks, rows.Err()
}

func (r *KanbanRepository) GetTask(ctx context.Context, projectID string, taskID string) (model.KanbanTask, error) {
	var task model.KanbanTask
	err := repository.DB(ctx, r.db).QueryRow(ctx, `
		SELECT
			kanban_tasks.id::text,
			kanban_tasks.column_id::text,
			kanban_tasks.project_id::text,
			kanban_tasks.title,
			kanban_tasks.description,
			kanban_tasks.assignee_id::text,
			users.full_name,
			users.avatar_url,
			to_char(kanban_tasks.start_date, 'YYYY-MM-DD'),
			kanban_tasks.due_date,
			kanban_tasks.priority,
			kanban_tasks.label,
			kanban_tasks.assigned_via,
			kanban_tasks.position,
			kanban_tasks.created_by::text,
			kanban_tasks.created_at,
			kanban_tasks.updated_at
		FROM kanban_tasks
		LEFT JOIN users ON users.id = kanban_tasks.assignee_id
		WHERE kanban_tasks.project_id = $1::uuid AND kanban_tasks.id = $2::uuid
	`, projectID, taskID).Scan(
		&task.ID, &task.ColumnID, &task.ProjectID, &task.Title, &task.Description,
		&task.AssigneeID, &task.AssigneeName, &task.AvatarURL, &task.StartDate, &task.DueDate,
		&task.Priority, &task.Label, &task.AssignedVia, &task.Position,
		&task.CreatedBy, &task.CreatedAt, &task.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return task, ErrKanbanTaskNotFound
	}
	task.AssigneeID = normalizeOptionalString(task.AssigneeID)
	task.AssigneeName = normalizeOptionalString(task.AssigneeName)
	task.AvatarURL = normalizeOptionalString(task.AvatarURL)
	return task, err
}

func (r *KanbanRepository) CreateTask(ctx context.Context, projectID string, params CreateKanbanTaskParams) (model.KanbanTask, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()
	tx, err := repository.DB(ctx, r.db).Begin(ctx)
	if err != nil {
		return model.KanbanTask{}, err
	}
	defer func() {
		if err != nil {
			_ = tx.Rollback(ctx)
		}
	}()

	if err = r.ensureColumnBelongsToProject(ctx, tx, projectID, params.ColumnID); err != nil {
		return model.KanbanTask{}, err
	}

	var position int
	if err = tx.QueryRow(
		ctx,
		`SELECT COALESCE(MAX(position), 0) + 1 FROM kanban_tasks WHERE project_id = $1::uuid AND column_id = $2::uuid`,
		projectID,
		params.ColumnID,
	).Scan(&position); err != nil {
		return model.KanbanTask{}, err
	}

	var task model.KanbanTask
	err = tx.QueryRow(
		ctx,
		`
			INSERT INTO kanban_tasks (
				column_id, project_id, title, description, assignee_id, due_date, priority, label, assigned_via, position, created_by, start_date
			)
			VALUES (
				$1::uuid, $2::uuid, $3, NULLIF($4, ''), NULLIF($5, '')::uuid, $6::timestamptz, $7, NULLIF($8, ''), $9, $10, $11::uuid, NULLIF($12, '')::date
			)
			RETURNING id::text, column_id::text, project_id::text, title, description, assignee_id::text, to_char(start_date, 'YYYY-MM-DD'), due_date, priority, label, assigned_via, position, created_by::text, created_at, updated_at
		`,
		params.ColumnID,
		projectID,
		params.Title,
		nullableText(params.Description),
		nullableUUID(params.AssigneeID),
		nullableTimestampString(params.DueDate),
		params.Priority,
		nullableText(params.Label),
		defaultAssignedVia(params.AssignedVia),
		position,
		params.CreatedBy,
		valueOrBlank(params.StartDate),
	).Scan(
		&task.ID,
		&task.ColumnID,
		&task.ProjectID,
		&task.Title,
		&task.Description,
		&task.AssigneeID,
		&task.StartDate,
		&task.DueDate,
		&task.Priority,
		&task.Label,
		&task.AssignedVia,
		&task.Position,
		&task.CreatedBy,
		&task.CreatedAt,
		&task.UpdatedAt,
	)
	if err != nil {
		return model.KanbanTask{}, err
	}

	task.AssigneeID = normalizeOptionalString(task.AssigneeID)
	task.AssigneeName = normalizeOptionalString(task.AssigneeName)
	task.AvatarURL = normalizeOptionalString(task.AvatarURL)

	if task.AssigneeID != nil {
		assignName, avatarURL, loadErr := r.lookupAssignee(ctx, tx, *task.AssigneeID)
		if loadErr != nil {
			return model.KanbanTask{}, loadErr
		}
		task.AssigneeName = assignName
		task.AvatarURL = avatarURL
	}

	if err = tx.Commit(ctx); err != nil {
		return model.KanbanTask{}, err
	}

	return task, nil
}

func (r *KanbanRepository) UpdateTask(ctx context.Context, projectID string, taskID string, params UpdateKanbanTaskParams) (model.KanbanTask, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()
	var task model.KanbanTask
	err := repository.DB(ctx, r.db).QueryRow(
		ctx,
		`
			UPDATE kanban_tasks
			SET
				title = $3,
				description = NULLIF($4, ''),
				assignee_id = NULLIF($5, '')::uuid,
				due_date = $6::timestamptz,
				start_date = CASE WHEN $10::boolean THEN NULLIF($11, '')::date ELSE start_date END,
				priority = $7,
				label = NULLIF($8, ''),
				assigned_via = CASE
					WHEN NULLIF($5, '')::uuid IS DISTINCT FROM assignee_id THEN $9
					ELSE assigned_via
				END,
				updated_at = NOW()
			WHERE project_id = $1::uuid AND id = $2::uuid
			RETURNING id::text, column_id::text, project_id::text, title, description, assignee_id::text, to_char(start_date, 'YYYY-MM-DD'), due_date, priority, label, assigned_via, position, created_by::text, created_at, updated_at
		`,
		projectID,
		taskID,
		params.Title,
		nullableText(params.Description),
		nullableUUID(params.AssigneeID),
		nullableTimestampString(params.DueDate),
		params.Priority,
		nullableText(params.Label),
		defaultAssignedVia(params.AssignedVia),
		params.StartDate != nil,
		valueOrBlank(params.StartDate),
	).Scan(
		&task.ID,
		&task.ColumnID,
		&task.ProjectID,
		&task.Title,
		&task.Description,
		&task.AssigneeID,
		&task.StartDate,
		&task.DueDate,
		&task.Priority,
		&task.Label,
		&task.AssignedVia,
		&task.Position,
		&task.CreatedBy,
		&task.CreatedAt,
		&task.UpdatedAt,
	)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return model.KanbanTask{}, ErrKanbanTaskNotFound
		}

		return model.KanbanTask{}, err
	}

	task.AssigneeID = normalizeOptionalString(task.AssigneeID)
	task.AssigneeName = normalizeOptionalString(task.AssigneeName)
	task.AvatarURL = normalizeOptionalString(task.AvatarURL)

	if task.AssigneeID != nil {
		assignName, avatarURL, loadErr := r.lookupAssignee(ctx, repository.DB(ctx, r.db), *task.AssigneeID)
		if loadErr != nil {
			return model.KanbanTask{}, loadErr
		}
		task.AssigneeName = assignName
		task.AvatarURL = avatarURL
	}

	return task, nil
}

func (r *KanbanRepository) DeleteTask(ctx context.Context, projectID string, taskID string) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()
	tx, err := repository.DB(ctx, r.db).Begin(ctx)
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			_ = tx.Rollback(ctx)
		}
	}()

	var columnID string
	var position int
	err = tx.QueryRow(
		ctx,
		`DELETE FROM kanban_tasks WHERE project_id = $1::uuid AND id = $2::uuid RETURNING column_id::text, position`,
		projectID,
		taskID,
	).Scan(&columnID, &position)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrKanbanTaskNotFound
		}

		return err
	}

	if _, err = tx.Exec(
		ctx,
		`UPDATE kanban_tasks SET position = position - 1 WHERE project_id = $1::uuid AND column_id = $2::uuid AND position > $3`,
		projectID,
		columnID,
		position,
	); err != nil {
		return err
	}

	return tx.Commit(ctx)
}

func (r *KanbanRepository) MoveTask(ctx context.Context, projectID string, taskID string, destinationColumnID string, destinationPosition int) error {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()
	tx, err := repository.DB(ctx, r.db).Begin(ctx)
	if err != nil {
		return err
	}
	defer func() {
		if err != nil {
			_ = tx.Rollback(ctx)
		}
	}()

	var currentColumnID string
	var currentPosition int
	err = tx.QueryRow(
		ctx,
		`SELECT column_id::text, position FROM kanban_tasks WHERE project_id = $1::uuid AND id = $2::uuid`,
		projectID,
		taskID,
	).Scan(&currentColumnID, &currentPosition)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrKanbanTaskNotFound
		}

		return err
	}

	if err = r.ensureColumnBelongsToProject(ctx, tx, projectID, destinationColumnID); err != nil {
		return err
	}

	maxPosition, err := r.maxTaskPosition(ctx, tx, projectID, destinationColumnID)
	if err != nil {
		return err
	}

	if currentColumnID == destinationColumnID {
		if maxPosition == 0 {
			destinationPosition = 1
		} else if destinationPosition > maxPosition {
			destinationPosition = maxPosition
		}

		if destinationPosition == currentPosition {
			return tx.Commit(ctx)
		}

		if destinationPosition < currentPosition {
			_, err = tx.Exec(
				ctx,
				`
					UPDATE kanban_tasks
					SET position = position + 1
					WHERE project_id = $1::uuid AND column_id = $2::uuid AND position >= $3 AND position < $4
				`,
				projectID,
				currentColumnID,
				destinationPosition,
				currentPosition,
			)
		} else {
			_, err = tx.Exec(
				ctx,
				`
					UPDATE kanban_tasks
					SET position = position - 1
					WHERE project_id = $1::uuid AND column_id = $2::uuid AND position > $3 AND position <= $4
				`,
				projectID,
				currentColumnID,
				currentPosition,
				destinationPosition,
			)
		}
		if err != nil {
			return err
		}
	} else {
		if destinationPosition > maxPosition+1 {
			destinationPosition = maxPosition + 1
		}

		if _, err = tx.Exec(
			ctx,
			`UPDATE kanban_tasks SET position = position - 1 WHERE project_id = $1::uuid AND column_id = $2::uuid AND position > $3`,
			projectID,
			currentColumnID,
			currentPosition,
		); err != nil {
			return err
		}

		if _, err = tx.Exec(
			ctx,
			`UPDATE kanban_tasks SET position = position + 1 WHERE project_id = $1::uuid AND column_id = $2::uuid AND position >= $3`,
			projectID,
			destinationColumnID,
			destinationPosition,
		); err != nil {
			return err
		}
	}

	if _, err = tx.Exec(
		ctx,
		`
			UPDATE kanban_tasks
			SET column_id = $3::uuid, position = $4, updated_at = NOW()
			WHERE project_id = $1::uuid AND id = $2::uuid
		`,
		projectID,
		taskID,
		destinationColumnID,
		destinationPosition,
	); err != nil {
		return err
	}

	return tx.Commit(ctx)
}

func (r *KanbanRepository) Snapshot(ctx context.Context, projectID string) (KanbanSnapshot, error) {
	ctx, cancel := repository.QueryContext(ctx)
	defer cancel()
	columns, err := r.ListColumns(ctx, projectID)
	if err != nil {
		return KanbanSnapshot{}, err
	}

	tasks, err := r.ListTasks(ctx, projectID)
	if err != nil {
		return KanbanSnapshot{}, err
	}

	sort.SliceStable(tasks, func(i int, j int) bool {
		if tasks[i].ColumnID == tasks[j].ColumnID {
			return tasks[i].Position < tasks[j].Position
		}

		return tasks[i].ColumnID < tasks[j].ColumnID
	})

	return KanbanSnapshot{
		Columns: columns,
		Tasks:   tasks,
	}, nil
}

func (r *KanbanRepository) resolveColumnInsertPosition(ctx context.Context, tx pgx.Tx, projectID string, requested *int) (int, error) {
	var maxPosition int
	if err := tx.QueryRow(ctx, `SELECT COALESCE(MAX(position), 0) FROM kanban_columns WHERE project_id = $1::uuid`, projectID).Scan(&maxPosition); err != nil {
		return 0, err
	}

	if requested == nil || *requested > maxPosition+1 {
		return maxPosition + 1, nil
	}

	if *requested < 1 {
		return 1, nil
	}

	return *requested, nil
}

func (r *KanbanRepository) insertDefaultColumns(ctx context.Context, tx pgx.Tx, projectID string, defaults []kanbanColumnSeed) error {
	for index, column := range defaults {
		if _, err := tx.Exec(
			ctx,
			`INSERT INTO kanban_columns (project_id, name, column_type, position, color) VALUES ($1::uuid, $2, $3, $4, $5)`,
			projectID,
			column.Name,
			column.ColumnType,
			index+1,
			column.Color,
		); err != nil {
			return err
		}
	}

	return nil
}

func defaultKanbanColumns() []kanbanColumnSeed {
	return []kanbanColumnSeed{
		{Name: "Backlog", Color: "#94A3B8", ColumnType: model.KanbanColumnTypeTodo},
		{Name: "To Do", Color: "#38BDF8", ColumnType: model.KanbanColumnTypeTodo},
		{Name: "In Progress", Color: "#F59E0B", ColumnType: model.KanbanColumnTypeInProgress},
		{Name: "Review", Color: "#8B5CF6", ColumnType: model.KanbanColumnTypeCustom},
		{Name: "Done", Color: "#22C55E", ColumnType: model.KanbanColumnTypeDone},
	}
}

func (r *KanbanRepository) ensureColumnBelongsToProject(ctx context.Context, tx queryRowExecutor, projectID string, columnID string) error {
	var found bool
	err := tx.QueryRow(ctx, `SELECT TRUE FROM kanban_columns WHERE project_id = $1::uuid AND id = $2::uuid`, projectID, columnID).Scan(&found)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrKanbanColumnNotFound
		}

		return err
	}

	return nil
}

func (r *KanbanRepository) maxTaskPosition(ctx context.Context, tx queryRowExecutor, projectID string, columnID string) (int, error) {
	var maxPosition int
	err := tx.QueryRow(
		ctx,
		`SELECT COALESCE(MAX(position), 0) FROM kanban_tasks WHERE project_id = $1::uuid AND column_id = $2::uuid`,
		projectID,
		columnID,
	).Scan(&maxPosition)
	return maxPosition, err
}

func (r *KanbanRepository) lookupAssignee(ctx context.Context, tx queryRowExecutor, assigneeID string) (*string, *string, error) {
	assigneeID = strings.TrimSpace(assigneeID)
	if assigneeID == "" {
		return nil, nil, nil
	}

	var fullName *string
	var avatarURL *string
	err := tx.QueryRow(ctx, `SELECT full_name, avatar_url FROM users WHERE id = $1::uuid`, assigneeID).Scan(&fullName, &avatarURL)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil, nil
		}

		return nil, nil, err
	}

	return fullName, avatarURL, nil
}

func nullableText(value *string) interface{} {
	if value == nil {
		return nil
	}

	trimmed := strings.TrimSpace(*value)
	if trimmed == "" {
		return ""
	}

	return trimmed
}

func nullableUUID(value *string) interface{} {
	if value == nil || strings.TrimSpace(*value) == "" {
		return nil
	}

	return strings.TrimSpace(*value)
}

func normalizeOptionalString(value *string) *string {
	if value == nil {
		return nil
	}

	trimmed := strings.TrimSpace(*value)
	if trimmed == "" {
		return nil
	}

	return &trimmed
}

func valueOrBlank(value *string) string {
	if value == nil {
		return ""
	}
	return strings.TrimSpace(*value)
}

func defaultAssignedVia(value string) string {
	trimmed := strings.TrimSpace(value)
	switch trimmed {
	case model.KanbanTaskAssignedViaAuto:
		return model.KanbanTaskAssignedViaAuto
	default:
		return model.KanbanTaskAssignedViaManual
	}
}
