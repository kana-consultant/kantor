package today

import (
	"context"
	"slices"
	"testing"

	"github.com/kana-consultant/kantor/backend/internal/dto"
	"github.com/kana-consultant/kantor/backend/internal/middleware"
	"github.com/kana-consultant/kantor/backend/internal/rbac"
)

type fakeRepo struct{ calls []string }

func (f *fakeRepo) OpenTasks(context.Context, string) ([]dto.TodayTask, error) {
	f.calls = append(f.calls, "tasks")
	return nil, nil
}

func (f *fakeRepo) Approvals(_ context.Context, kind string, _ int) (dto.TodayApproval, error) {
	f.calls = append(f.calls, kind)
	return dto.TodayApproval{Kind: kind}, nil
}

func (f *fakeRepo) ProjectDeadlines(context.Context, string, string) ([]dto.TodayDeadline, error) {
	f.calls = append(f.calls, "projects")
	return nil, nil
}

func (f *fakeRepo) InvoiceDeadlines(context.Context, string) ([]dto.TodayDeadline, error) {
	f.calls = append(f.calls, "invoices")
	return nil, nil
}

func (f *fakeRepo) SubscriptionDeadlines(context.Context, string, string) ([]dto.TodayDeadline, error) {
	f.calls = append(f.calls, "subscriptions")
	return nil, nil
}

type fakeLeads struct{ calls, unassigned int }

func (f *fakeLeads) FollowUpsOf(_ context.Context, _ string, _ int, withUnassigned bool) (dto.TodayLeads, error) {
	f.calls++
	if withUnassigned {
		f.unassigned++
	}
	return dto.TodayLeads{}, nil
}

func caller(modules []string, permissions ...string) middleware.Principal {
	roles := map[string]rbac.ModuleRole{}
	for _, module := range modules {
		roles[module] = rbac.ModuleRole{}
	}
	cached := &rbac.CachedPermissions{Permissions: map[string]bool{}}
	for _, permission := range permissions {
		cached.Permissions[permission] = true
	}
	return middleware.Principal{UserID: "u1", ModuleRoles: roles, Permissions: permissions, Cached: cached}
}

// Every section is asked for only when the caller may see it: the endpoint
// has no permission of its own.
func TestGetAsksOnlyForWhatTheCallerMaySee(t *testing.T) {
	for name, test := range map[string]struct {
		caller middleware.Principal
		want   []string
		leads  int
	}{
		"no access": {caller(nil), nil, 0},
		"permission without a role in the module": {
			caller([]string{rbac.ModuleMarketing}, "operational:task:view", "operational:invoice:view", "hris:debt:manage"), nil, 0,
		},
		"staff": {
			caller([]string{rbac.ModuleOperational}, "operational:task:view", "operational:project:view"), []string{"tasks", "projects"}, 0,
		},
		"approve needs view_all too": {caller([]string{rbac.ModuleHRIS}, "hris:reimbursement:approve"), nil, 0},
		"hr": {
			caller([]string{rbac.ModuleHRIS}, "hris:reimbursement:approve", "hris:reimbursement:view_all", "hris:subscription:view"),
			[]string{dto.ApprovalReimbursementReview, "subscriptions"}, 0,
		},
		"sales": {caller([]string{rbac.ModuleMarketing}, "marketing:leads:view"), nil, 1},
	} {
		repo, leads := &fakeRepo{}, &fakeLeads{}
		result, err := New(repo, leads).Get(context.Background(), test.caller)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if !slices.Equal(repo.calls, test.want) {
			t.Errorf("%s: asked for %v, want %v", name, repo.calls, test.want)
		}
		if leads.calls != test.leads || leads.unassigned != 0 {
			t.Errorf("%s: leads asked %d times (%d with unassigned), want %d", name, leads.calls, leads.unassigned, test.leads)
		}
		if (result.Leads != nil) != (test.leads > 0) || (result.Tasks != nil) != slices.Contains(test.want, "tasks") {
			t.Errorf("%s: a section without access must be null: %+v", name, result)
		}
	}
}

func TestGroupTasks(t *testing.T) {
	day := func(value string) *string { return &value }
	task := func(id string, start *string, due *string) dto.TodayTask {
		return dto.TodayTask{ID: id, StartDate: start, DueDate: due}
	}
	groups := groupTasks([]dto.TodayTask{
		task("late", nil, day("2026-12-24")),
		task("late although it starts today", day("2026-12-25"), day("2026-12-24")),
		task("due", nil, day("2026-12-25")),
		task("starts", day("2026-12-25"), day("2027-03-01")),
		task("soon", nil, day("2027-01-01")),
		task("later", nil, day("2027-01-02")),
		task("no date", nil, nil),
	}, "2026-12-25", "2027-01-01")
	if len(groups.Overdue) != 2 || len(groups.DueToday) != 2 || len(groups.Upcoming) != 1 || groups.LaterCount != 1 || groups.NoDateCount != 1 {
		t.Errorf("unexpected groups %+v", groups)
	}
}

func TestSortDeadlines(t *testing.T) {
	deadlines := []dto.TodayDeadline{{Title: "B", Date: "2027-01-02"}, {Title: "A", Date: "2027-01-02"}, {Title: "Late", Date: "2026-12-20"}}
	sortDeadlines(deadlines, "2026-12-25")
	if deadlines[0].Title != "Late" || deadlines[0].DaysLeft != -5 || deadlines[1].Title != "A" || deadlines[1].DaysLeft != 8 {
		t.Errorf("unexpected order %+v", deadlines)
	}
}
