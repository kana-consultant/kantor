package operational

import (
	"errors"
	"testing"
	"time"

	operationaldto "github.com/kana-consultant/kantor/backend/internal/dto/operational"
	operationalrepo "github.com/kana-consultant/kantor/backend/internal/repository/operational"
)

func intPtr(value int) *int { return &value }

func TestBuildContractMarksRevisionsPastTheQuota(t *testing.T) {
	t.Parallel()

	row := operationalrepo.ProjectContractRow{ProjectStatus: "active", RevisionQuota: intPtr(2)}
	contract := buildContract(row, []operationalrepo.ProjectRevisionRow{
		{ID: "r1", RevisionNo: 1, Status: "done"},
		{ID: "r2", RevisionNo: 2, Status: "rejected", ExtraFee: 900},
		{ID: "r3", RevisionNo: 3, Status: "in_progress"},
		{ID: "r4", RevisionNo: 4, Status: "new", ExtraFee: 500},
	}, "2026-12-25")

	if contract.RevisionsUsed != 3 || contract.RevisionsOutOfContract != 1 || contract.ExtraFeeTotal != 500 {
		t.Fatalf("used/out/fee = %d/%d/%d, want 3/1/500", contract.RevisionsUsed, contract.RevisionsOutOfContract, contract.ExtraFeeTotal)
	}
	for _, revision := range contract.Revisions {
		if want := revision.ID == "r4"; revision.OutOfContract != want {
			t.Errorf("%s out of contract = %v, want %v", revision.ID, revision.OutOfContract, want)
		}
	}

	row.RevisionQuota = nil
	if open := buildContract(row, []operationalrepo.ProjectRevisionRow{{ID: "r1", Status: "new"}}, "2026-12-25"); open.RevisionsOutOfContract != 0 {
		t.Errorf("without a quota nothing is out of contract, got %d", open.RevisionsOutOfContract)
	}
}

func TestContractState(t *testing.T) {
	t.Parallel()

	const today = "2026-12-25"
	cases := []struct {
		name   string
		status string
		start  *string
		end    *string
		want   string
		days   *int
	}{
		{"no end date", "active", stringPtr("2026-12-01"), nil, operationaldto.ContractStateNotSet, nil},
		{"running", "active", stringPtr("2026-12-01"), stringPtr("2027-01-31"), operationaldto.ContractStateActive, intPtr(37)},
		{"starts later", "active", stringPtr("2027-01-02"), stringPtr("2027-01-31"), operationaldto.ContractStateUpcoming, intPtr(37)},
		{"ends today", "active", nil, stringPtr(today), operationaldto.ContractStateEndingSoon, intPtr(0)},
		{"eight days left", "active", nil, stringPtr("2027-01-02"), operationaldto.ContractStateActive, intPtr(8)},
		{"past the end", "active", nil, stringPtr("2026-12-24"), operationaldto.ContractStateOverdue, intPtr(-1)},
		{"finished late", "completed", nil, stringPtr("2026-12-24"), operationaldto.ContractStateFinished, intPtr(-1)},
	}
	for _, tc := range cases {
		state, days := contractState(tc.status, tc.start, tc.end, today)
		if state != tc.want {
			t.Errorf("%s: state = %q, want %q", tc.name, state, tc.want)
		}
		if (days == nil) != (tc.days == nil) || (days != nil && *days != *tc.days) {
			t.Errorf("%s: days left = %v, want %v", tc.name, days, tc.days)
		}
	}
}

func TestTimelineTaskFallsBackToTheCreationDay(t *testing.T) {
	t.Parallel()

	const today = "2026-12-25"
	planned := timelineTask(operationalrepo.TimelineTaskRow{ColumnType: "todo", CreatedOn: "2026-12-01", StartDate: stringPtr("2026-12-10"), DueDate: stringPtr("2026-12-20")}, today)
	if planned.StartDate != "2026-12-10" || planned.StartEstimated || planned.Status != "overdue" {
		t.Errorf("planned task = %+v", planned)
	}

	estimated := timelineTask(operationalrepo.TimelineTaskRow{ColumnType: "todo", CreatedOn: "2026-12-22", DueDate: stringPtr("2026-12-20")}, today)
	if estimated.StartDate != "2026-12-20" || !estimated.StartEstimated {
		t.Errorf("a task made after its deadline starts on the deadline, got %+v", estimated)
	}
}

func TestNormalizeTaskStartDate(t *testing.T) {
	t.Parallel()

	due := time.Date(2026, 12, 25, 0, 0, 0, 0, time.UTC)
	if got, err := normalizeTaskStartDate(stringPtr(" 2026-12-25 "), &due); err != nil || got == nil || *got != "2026-12-25" {
		t.Errorf("normalizeTaskStartDate() = %v, %v", got, err)
	}
	if _, err := normalizeTaskStartDate(stringPtr("25-12-2026"), nil); !errors.Is(err, ErrInvalidTaskStartDate) {
		t.Errorf("a malformed date must be refused, got %v", err)
	}
	if _, err := normalizeTaskStartDate(stringPtr("2026-12-26"), &due); !errors.Is(err, ErrTaskStartAfterDue) {
		t.Errorf("a start after the deadline must be refused, got %v", err)
	}
	if got, err := normalizeTaskStartDate(stringPtr(""), &due); err != nil || got == nil || *got != "" {
		t.Errorf("an empty value clears the date, got %v, %v", got, err)
	}
}
