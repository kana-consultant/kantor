package operational

import "time"

// Contract states, derived from the dates and the project status.
const (
	ContractStateNotSet     = "not_set"     // no end date
	ContractStateUpcoming   = "upcoming"    // starts later
	ContractStateActive     = "active"      // running
	ContractStateEndingSoon = "ending_soon" // ends within ContractEndingSoonDays
	ContractStateOverdue    = "overdue"     // past the end date and not finished
	ContractStateFinished   = "finished"    // project completed or archived

	ContractEndingSoonDays = 7
)

// UpdateProjectContractRequest replaces the dates and the quota (null clears
// them). SOWDocumentID left out keeps the linked SOW and "" unlinks it;
// changing it needs operational:legal_document:view.
type UpdateProjectContractRequest struct {
	StartDate     *string `json:"start_date" validate:"omitempty,datetime=2006-01-02"`
	EndDate       *string `json:"end_date" validate:"omitempty,datetime=2006-01-02"`
	RevisionQuota *int    `json:"revision_quota" validate:"omitempty,min=0,max=100"`
	SOWDocumentID *string `json:"sow_document_id" validate:"omitempty,max=36"`
}

type ProjectRevisionRequest struct {
	Title       string `json:"title" validate:"required,min=2,max=200"`
	Description string `json:"description" validate:"max=4000"`
	RequestedBy string `json:"requested_by" validate:"max=200"`
	RequestedOn string `json:"requested_on" validate:"required,datetime=2006-01-02"`
	Status      string `json:"status" validate:"required,oneof=new in_progress done rejected"`
	ExtraFee    int64  `json:"extra_fee" validate:"min=0,max=1000000000000"`
}

// ContractSOW is what project members see of the linked SOW; its contents
// stay behind the legal document permission.
type ContractSOW struct {
	ID        string  `json:"id"`
	Title     string  `json:"title"`
	DocNumber *string `json:"doc_number"`
	Status    string  `json:"status"`
}

type ProjectRevision struct {
	ID          string `json:"id"`
	RevisionNo  int    `json:"revision_no"`
	Title       string `json:"title"`
	Description string `json:"description"`
	RequestedBy string `json:"requested_by"`
	RequestedOn string `json:"requested_on"`
	Status      string `json:"status"`
	ExtraFee    int64  `json:"extra_fee"`
	// OutOfContract: this revision came after the agreed number was used up.
	OutOfContract bool      `json:"out_of_contract"`
	CreatedByName *string   `json:"created_by_name"`
	CreatedAt     time.Time `json:"created_at"`
}

type ProjectContract struct {
	StartDate     *string      `json:"start_date"`
	EndDate       *string      `json:"end_date"`
	RevisionQuota *int         `json:"revision_quota"`
	SOW           *ContractSOW `json:"sow"`
	State         string       `json:"state"`
	// DaysLeft counts to the end date: 0 today, negative once it has passed.
	DaysLeft *int `json:"days_left"`
	// RevisionsUsed leaves out rejected revisions.
	RevisionsUsed          int               `json:"revisions_used"`
	RevisionsOutOfContract int               `json:"revisions_out_of_contract"`
	ExtraFeeTotal          int64             `json:"extra_fee_total"`
	Revisions              []ProjectRevision `json:"revisions"`
}

// TimelineTask is a kanban task on the project timeline.
type TimelineTask struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	ColumnID string `json:"column_id"`
	Column   string `json:"column"`
	Priority string `json:"priority"`
	// Status: open, done or overdue, as on the "my tasks" list.
	Status       string  `json:"status"`
	AssigneeID   *string `json:"assignee_id"`
	AssigneeName *string `json:"assignee_name"`
	// StartDate falls back to the day the task was made; StartEstimated says so.
	StartDate      string  `json:"start_date"`
	StartEstimated bool    `json:"start_estimated"`
	DueDate        *string `json:"due_date"`
}

type ProjectTimeline struct {
	Today     string         `json:"today"`
	StartDate *string        `json:"start_date"`
	EndDate   *string        `json:"end_date"`
	Tasks     []TimelineTask `json:"tasks"`
}
