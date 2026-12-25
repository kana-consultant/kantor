package operational

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"

	operationaldto "github.com/kana-consultant/kantor/backend/internal/dto/operational"
	notificationsrepo "github.com/kana-consultant/kantor/backend/internal/repository/notifications"
	operationalrepo "github.com/kana-consultant/kantor/backend/internal/repository/operational"
)

var (
	ErrProjectRevisionNotFound = errors.New("revisi tidak ditemukan")
	ErrContractDates           = errors.New("tanggal selesai tidak boleh sebelum tanggal mulai")
	ErrContractSOWInvalid      = errors.New("SOW tidak ditemukan atau sudah dibatalkan")
	ErrContractSOWForbidden    = errors.New("anda tidak memiliki izin memilih dokumen legal")
)

type projectContractsRepository interface {
	GetContract(ctx context.Context, projectID string) (operationalrepo.ProjectContractRow, error)
	UpdateContract(ctx context.Context, projectID string, params operationalrepo.UpdateProjectContractParams) error
	ListRevisions(ctx context.Context, projectID string) ([]operationalrepo.ProjectRevisionRow, error)
	CreateRevision(ctx context.Context, projectID string, params operationalrepo.ProjectRevisionParams, createdBy string) (string, error)
	UpdateRevision(ctx context.Context, projectID string, revisionID string, params operationalrepo.ProjectRevisionParams) error
	DeleteRevision(ctx context.Context, projectID string, revisionID string) error
	ListTimelineTasks(ctx context.Context, projectID string, timezone string) ([]operationalrepo.TimelineTaskRow, error)
}

type contractNotifications interface {
	CreateMany(ctx context.Context, params []notificationsrepo.CreateParams) error
}

// ProjectContractsService keeps the agreed terms of a project: its dates, the
// SOW behind it, and how many client revisions it includes.
type ProjectContractsService struct {
	repo   projectContractsRepository
	notifs contractNotifications
	now    func() time.Time
}

func NewProjectContractsService(repo projectContractsRepository, notifs contractNotifications) *ProjectContractsService {
	return &ProjectContractsService{repo: repo, notifs: notifs, now: time.Now}
}

func (s *ProjectContractsService) today() string {
	return s.now().In(time.Local).Format(time.DateOnly)
}

func (s *ProjectContractsService) Get(ctx context.Context, projectID string) (operationaldto.ProjectContract, error) {
	row, err := s.repo.GetContract(ctx, projectID)
	if err != nil {
		return operationaldto.ProjectContract{}, mapContractError(err)
	}
	revisions, err := s.repo.ListRevisions(ctx, projectID)
	if err != nil {
		return operationaldto.ProjectContract{}, err
	}
	return buildContract(row, revisions, s.today()), nil
}

// buildContract derives what the page shows: the state of the term and which
// revisions fall outside the agreed number. Revisions count in the order they
// were logged; rejected ones do not count.
func buildContract(row operationalrepo.ProjectContractRow, revisions []operationalrepo.ProjectRevisionRow, today string) operationaldto.ProjectContract {
	contract := operationaldto.ProjectContract{
		StartDate:     row.StartDate,
		EndDate:       row.EndDate,
		RevisionQuota: row.RevisionQuota,
		Revisions:     make([]operationaldto.ProjectRevision, 0, len(revisions)),
	}
	if row.SOWID != nil && row.SOWTitle != nil && row.SOWStatus != nil {
		contract.SOW = &operationaldto.ContractSOW{ID: *row.SOWID, Title: *row.SOWTitle, DocNumber: row.SOWNumber, Status: *row.SOWStatus}
	}
	contract.State, contract.DaysLeft = contractState(row.ProjectStatus, row.StartDate, row.EndDate, today)

	for _, revision := range revisions {
		item := operationaldto.ProjectRevision{
			ID: revision.ID, RevisionNo: revision.RevisionNo, Title: revision.Title, Description: revision.Description,
			RequestedBy: revision.RequestedBy, RequestedOn: revision.RequestedOn, Status: revision.Status,
			ExtraFee: revision.ExtraFee, CreatedByName: revision.CreatedByName, CreatedAt: revision.CreatedAt,
		}
		if revision.Status != "rejected" {
			contract.RevisionsUsed++
			contract.ExtraFeeTotal += revision.ExtraFee
			if row.RevisionQuota != nil && contract.RevisionsUsed > *row.RevisionQuota {
				item.OutOfContract = true
				contract.RevisionsOutOfContract++
			}
		}
		contract.Revisions = append(contract.Revisions, item)
	}
	return contract
}

func contractState(projectStatus string, start *string, end *string, today string) (string, *int) {
	var daysLeft *int
	if end != nil {
		if days, ok := daysBetween(today, *end); ok {
			daysLeft = &days
		}
	}
	switch {
	case projectStatus == "completed" || projectStatus == "archived":
		return operationaldto.ContractStateFinished, daysLeft
	case daysLeft == nil:
		return operationaldto.ContractStateNotSet, nil
	case *daysLeft < 0:
		return operationaldto.ContractStateOverdue, daysLeft
	case start != nil && *start > today:
		return operationaldto.ContractStateUpcoming, daysLeft
	case *daysLeft <= operationaldto.ContractEndingSoonDays:
		return operationaldto.ContractStateEndingSoon, daysLeft
	default:
		return operationaldto.ContractStateActive, daysLeft
	}
}

// daysBetween counts calendar days between two YYYY-MM-DD dates.
func daysBetween(from string, to string) (int, bool) {
	start, err := time.Parse(time.DateOnly, from)
	if err != nil {
		return 0, false
	}
	end, err := time.Parse(time.DateOnly, to)
	if err != nil {
		return 0, false
	}
	return int(end.Sub(start).Hours() / 24), true
}

func (s *ProjectContractsService) Update(ctx context.Context, projectID string, input operationaldto.UpdateProjectContractRequest, canPickSOW bool) (operationaldto.ProjectContract, error) {
	params := operationalrepo.UpdateProjectContractParams{
		StartDate:     input.StartDate,
		EndDate:       input.EndDate,
		RevisionQuota: input.RevisionQuota,
	}
	if params.StartDate != nil && params.EndDate != nil && *params.EndDate < *params.StartDate {
		return operationaldto.ProjectContract{}, ErrContractDates
	}
	if input.SOWDocumentID != nil {
		current, err := s.repo.GetContract(ctx, projectID)
		if err != nil {
			return operationaldto.ProjectContract{}, mapContractError(err)
		}
		requested := strings.TrimSpace(*input.SOWDocumentID)
		linked := ""
		if current.SOWID != nil {
			linked = *current.SOWID
		}
		// Only a change is checked, so saving the form with the SOW it was
		// opened with never fails.
		if requested != linked {
			if !canPickSOW {
				return operationaldto.ProjectContract{}, ErrContractSOWForbidden
			}
			params.SetSOW = true
			if requested != "" {
				if _, err := uuid.Parse(requested); err != nil {
					return operationaldto.ProjectContract{}, ErrContractSOWInvalid
				}
				params.SOWID = &requested
			}
		}
	}
	if err := s.repo.UpdateContract(ctx, projectID, params); err != nil {
		return operationaldto.ProjectContract{}, mapContractError(err)
	}
	return s.Get(ctx, projectID)
}

func revisionParams(input operationaldto.ProjectRevisionRequest) operationalrepo.ProjectRevisionParams {
	return operationalrepo.ProjectRevisionParams{
		Title:       strings.TrimSpace(input.Title),
		Description: strings.TrimSpace(input.Description),
		RequestedBy: strings.TrimSpace(input.RequestedBy),
		RequestedOn: input.RequestedOn,
		Status:      input.Status,
		ExtraFee:    input.ExtraFee,
	}
}

// CreateRevision logs a client revision. When it goes past the agreed number,
// the person who made the project is told, unless they logged it themselves.
func (s *ProjectContractsService) CreateRevision(ctx context.Context, projectID string, input operationaldto.ProjectRevisionRequest, actorID string) (operationaldto.ProjectContract, string, error) {
	revisionID, err := s.repo.CreateRevision(ctx, projectID, revisionParams(input), actorID)
	if err != nil {
		return operationaldto.ProjectContract{}, "", mapContractError(err)
	}
	contract, err := s.Get(ctx, projectID)
	if err != nil {
		return operationaldto.ProjectContract{}, "", err
	}
	for _, revision := range contract.Revisions {
		if revision.ID == revisionID && revision.OutOfContract {
			s.notifyOutOfContract(ctx, projectID, actorID, revision, *contract.RevisionQuota)
		}
	}
	return contract, revisionID, nil
}

func (s *ProjectContractsService) notifyOutOfContract(ctx context.Context, projectID string, actorID string, revision operationaldto.ProjectRevision, quota int) {
	if s.notifs == nil {
		return
	}
	row, err := s.repo.GetContract(ctx, projectID)
	if err != nil || row.CreatedBy == nil || *row.CreatedBy == actorID {
		return
	}
	referenceType := "project"
	// The revision is saved; a failed notification must not undo that.
	if err := s.notifs.CreateMany(ctx, []notificationsrepo.CreateParams{{
		UserID:        *row.CreatedBy,
		Type:          "project.revision.out_of_contract",
		Title:         "Revisi di luar kontrak",
		Message:       fmt.Sprintf("%s: revisi \"%s\" melewati jatah %d revisi.", row.ProjectName, revision.Title, quota),
		ReferenceType: &referenceType,
		ReferenceID:   &projectID,
	}}); err != nil {
		slog.ErrorContext(ctx, "notify out-of-contract revision", "project_id", projectID, "error", err)
	}
}

func (s *ProjectContractsService) UpdateRevision(ctx context.Context, projectID string, revisionID string, input operationaldto.ProjectRevisionRequest) (operationaldto.ProjectContract, error) {
	if err := s.repo.UpdateRevision(ctx, projectID, revisionID, revisionParams(input)); err != nil {
		return operationaldto.ProjectContract{}, mapContractError(err)
	}
	return s.Get(ctx, projectID)
}

func (s *ProjectContractsService) DeleteRevision(ctx context.Context, projectID string, revisionID string) (operationaldto.ProjectContract, error) {
	if err := s.repo.DeleteRevision(ctx, projectID, revisionID); err != nil {
		return operationaldto.ProjectContract{}, mapContractError(err)
	}
	return s.Get(ctx, projectID)
}

// localTimezone is the IANA name of the app timezone (cmd/server sets
// time.Local), for queries that turn a timestamp into a calendar day.
func localTimezone() string {
	if name := time.Local.String(); name != "" && name != "Local" {
		return name
	}
	return "Asia/Jakarta"
}

func (s *ProjectContractsService) Timeline(ctx context.Context, projectID string) (operationaldto.ProjectTimeline, error) {
	row, err := s.repo.GetContract(ctx, projectID)
	if err != nil {
		return operationaldto.ProjectTimeline{}, mapContractError(err)
	}
	tasks, err := s.repo.ListTimelineTasks(ctx, projectID, localTimezone())
	if err != nil {
		return operationaldto.ProjectTimeline{}, err
	}
	timeline := operationaldto.ProjectTimeline{
		Today: s.today(), StartDate: row.StartDate, EndDate: row.EndDate,
		Tasks: make([]operationaldto.TimelineTask, 0, len(tasks)),
	}
	for _, task := range tasks {
		timeline.Tasks = append(timeline.Tasks, timelineTask(task, timeline.Today))
	}
	return timeline, nil
}

// timelineTask places a task. Without a start date the day it was made is
// used, but never later than its deadline.
func timelineTask(row operationalrepo.TimelineTaskRow, today string) operationaldto.TimelineTask {
	due := ""
	if row.DueDate != nil {
		due = *row.DueDate
	}
	task := operationaldto.TimelineTask{
		ID: row.ID, Title: row.Title, ColumnID: row.ColumnID, Column: row.ColumnName, Priority: row.Priority,
		Status:     computeTaskStatus(row.ColumnType, row.ColumnName, due, today),
		AssigneeID: row.AssigneeID, AssigneeName: row.AssigneeName, DueDate: row.DueDate,
	}
	if row.StartDate != nil {
		task.StartDate = *row.StartDate
	} else {
		task.StartDate, task.StartEstimated = row.CreatedOn, true
	}
	if due != "" && task.StartDate > due {
		task.StartDate = due
	}
	return task
}

func mapContractError(err error) error {
	switch {
	case errors.Is(err, operationalrepo.ErrProjectNotFound):
		return ErrProjectNotFound
	case errors.Is(err, operationalrepo.ErrProjectRevisionNotFound):
		return ErrProjectRevisionNotFound
	case errors.Is(err, operationalrepo.ErrProjectSOWNotFound):
		return ErrContractSOWInvalid
	}
	return err
}
