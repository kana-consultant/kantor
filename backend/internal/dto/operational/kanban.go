package operational

import "time"

type CreateKanbanColumnRequest struct {
	Name     string  `json:"name" validate:"required,min=2,max=120"`
	Color    *string `json:"color"`
	Position *int    `json:"position" validate:"omitempty,min=1"`
}

type UpdateKanbanColumnRequest struct {
	Name  string  `json:"name" validate:"required,min=2,max=120"`
	Color *string `json:"color"`
}

type ReorderKanbanColumnsRequest struct {
	ColumnIDs []string `json:"column_ids" validate:"required,min=1,dive,uuid4"`
}

type CreateKanbanTaskRequest struct {
	ColumnID    string                 `json:"column_id" validate:"required,uuid4"`
	Title       string                 `json:"title" validate:"required,min=2,max=160"`
	Description *string                `json:"description"`
	AssigneeID  *string                `json:"assignee_id" validate:"omitempty,uuid4"`
	StartDate   *string                `json:"start_date" validate:"omitempty,max=10"` // YYYY-MM-DD
	DueDate     *time.Time             `json:"due_date"`
	Priority    string                 `json:"priority" validate:"required,oneof=low medium high critical"`
	Label       *string                `json:"label"`
	Fields      []KanbanTaskFieldInput `json:"fields" validate:"omitempty,max=50,dive"`
}

type UpdateKanbanTaskRequest struct {
	Title       string  `json:"title" validate:"required,min=2,max=160"`
	Description *string `json:"description"`
	AssigneeID  *string `json:"assignee_id" validate:"omitempty,uuid4"`
	// StartDate is YYYY-MM-DD. Leaving it out keeps the stored date; "" clears it.
	StartDate *string                `json:"start_date" validate:"omitempty,max=10"`
	DueDate   *time.Time             `json:"due_date"`
	Priority  string                 `json:"priority" validate:"required,oneof=low medium high critical"`
	Label     *string                `json:"label"`
	Fields    []KanbanTaskFieldInput `json:"fields" validate:"omitempty,max=50,dive"`
}

type MoveKanbanTaskRequest struct {
	ColumnID string `json:"column_id" validate:"required,uuid4"`
	Position int    `json:"position" validate:"required,min=1"`
}

// MyTaskItem is a cross-project task assigned to the calling user.
type MyTaskItem struct {
	TaskID      string `json:"task_id"`
	Title       string `json:"title"`
	ProjectID   string `json:"project_id"`
	ProjectName string `json:"project_name"`
	ColumnName  string `json:"column_name"`
	Status      string `json:"status"`
	StartDate   string `json:"start_date"`
	DueDate     string `json:"due_date"`
	Priority    string `json:"priority"`
}

type ListKanbanTasksQuery struct {
	Search     string
	ColumnID   string
	AssigneeID string
	Priority   string
	Label      string
	DueDate    string
	Limit      int
	Offset     int
}
