// Package today gathers what waits for one person across the modules.
package today

import (
	"cmp"
	"context"
	"slices"
	"time"

	"github.com/kana-consultant/kantor/backend/internal/dto"
	"github.com/kana-consultant/kantor/backend/internal/middleware"
	"github.com/kana-consultant/kantor/backend/internal/rbac"
)

const (
	upcomingTaskDays         = 7
	projectDeadlineDays      = 14
	invoiceDeadlineDays      = 7
	subscriptionDeadlineDays = 7

	approvalItems = 5
	leadItems     = 8
)

type repository interface {
	OpenTasks(ctx context.Context, userID string) ([]dto.TodayTask, error)
	Approvals(ctx context.Context, kind string, limit int) (dto.TodayApproval, error)
	ProjectDeadlines(ctx context.Context, userID string, until string) ([]dto.TodayDeadline, error)
	InvoiceDeadlines(ctx context.Context, until string) ([]dto.TodayDeadline, error)
	SubscriptionDeadlines(ctx context.Context, userID string, until string) ([]dto.TodayDeadline, error)
}

type leadFollowUps interface {
	FollowUpsOf(ctx context.Context, userID string, limit int, withUnassigned bool) (dto.TodayLeads, error)
}

type Service struct {
	repo  repository
	leads leadFollowUps
	now   func() time.Time
}

func New(repo repository, leads leadFollowUps) *Service {
	return &Service{repo: repo, leads: leads, now: time.Now}
}

// approvalRules names who decides on what: every permission must be held, the
// same ones the matching buttons ask for.
var approvalRules = []struct {
	kind        string
	permissions []string
}{
	{dto.ApprovalReimbursementReview, []string{"hris:reimbursement:approve", "hris:reimbursement:view_all"}},
	{dto.ApprovalReimbursementPayment, []string{"hris:reimbursement:mark_paid", "hris:reimbursement:view_all"}},
	{dto.ApprovalDebtReview, []string{"hris:debt:manage"}},
	{dto.ApprovalDebtDisburse, []string{"hris:debt:manage"}},
	{dto.ApprovalDebtRepayment, []string{"hris:debt:manage"}},
	{dto.ApprovalFinanceReview, []string{"hris:finance:approve"}},
	{dto.ApprovalBonusReview, []string{"hris:bonus:approve"}},
}

// Get builds the page for the caller. It runs outside the module routes, so
// every section checks the module role and the permission itself.
func (s *Service) Get(ctx context.Context, caller middleware.Principal) (dto.Today, error) {
	now := s.now().In(time.Local)
	date := now.Format(time.DateOnly)
	until := func(days int) string { return now.AddDate(0, 0, days).Format(time.DateOnly) }

	result := dto.Today{Date: date, Approvals: []dto.TodayApproval{}, Deadlines: []dto.TodayDeadline{}}

	if caller.CanInModule(rbac.ModuleOperational, "operational:task:view") {
		tasks, err := s.repo.OpenTasks(ctx, caller.UserID)
		if err != nil {
			return dto.Today{}, err
		}
		grouped := groupTasks(tasks, date, until(upcomingTaskDays))
		result.Tasks = &grouped
	}

	for _, rule := range approvalRules {
		if !holdsAll(caller, rbac.ModuleHRIS, rule.permissions) {
			continue
		}
		result.CanApprove = true
		group, err := s.repo.Approvals(ctx, rule.kind, approvalItems)
		if err != nil {
			return dto.Today{}, err
		}
		if group.Count > 0 {
			result.Approvals = append(result.Approvals, group)
		}
	}

	if s.leads != nil && caller.CanInModule(rbac.ModuleMarketing, "marketing:leads:view") {
		leads, err := s.leads.FollowUpsOf(ctx, caller.UserID, leadItems, caller.CanInModule(rbac.ModuleMarketing, "marketing:leads:edit"))
		if err != nil {
			return dto.Today{}, err
		}
		result.Leads = &leads
	}

	add := func(deadlines []dto.TodayDeadline, err error) error {
		result.Deadlines = append(result.Deadlines, deadlines...)
		return err
	}
	if caller.CanInModule(rbac.ModuleOperational, "operational:project:view") {
		if err := add(s.repo.ProjectDeadlines(ctx, caller.UserID, until(projectDeadlineDays))); err != nil {
			return dto.Today{}, err
		}
	}
	if caller.CanInModule(rbac.ModuleOperational, "operational:invoice:view") {
		if err := add(s.repo.InvoiceDeadlines(ctx, until(invoiceDeadlineDays))); err != nil {
			return dto.Today{}, err
		}
	}
	if caller.CanInModule(rbac.ModuleHRIS, "hris:subscription:view") {
		if err := add(s.repo.SubscriptionDeadlines(ctx, caller.UserID, until(subscriptionDeadlineDays))); err != nil {
			return dto.Today{}, err
		}
	}
	sortDeadlines(result.Deadlines, date)
	return result, nil
}

func holdsAll(caller middleware.Principal, moduleID string, permissions []string) bool {
	for _, permission := range permissions {
		if !caller.CanInModule(moduleID, permission) {
			return false
		}
	}
	return true
}

func groupTasks(tasks []dto.TodayTask, today string, upcomingUntil string) dto.TodayTasks {
	groups := dto.TodayTasks{Overdue: []dto.TodayTask{}, DueToday: []dto.TodayTask{}, Upcoming: []dto.TodayTask{}}
	for _, task := range tasks {
		startsToday := task.StartDate != nil && *task.StartDate == today
		switch {
		case task.DueDate != nil && *task.DueDate < today:
			groups.Overdue = append(groups.Overdue, task)
		case startsToday || (task.DueDate != nil && *task.DueDate == today):
			groups.DueToday = append(groups.DueToday, task)
		case task.DueDate == nil:
			groups.NoDateCount++
		case *task.DueDate <= upcomingUntil:
			groups.Upcoming = append(groups.Upcoming, task)
		default:
			groups.LaterCount++
		}
	}
	return groups
}

func sortDeadlines(deadlines []dto.TodayDeadline, today string) {
	from, _ := time.Parse(time.DateOnly, today)
	for index := range deadlines {
		if day, err := time.Parse(time.DateOnly, deadlines[index].Date); err == nil {
			deadlines[index].DaysLeft = int(day.Sub(from).Hours() / 24)
		}
	}
	slices.SortStableFunc(deadlines, func(a, b dto.TodayDeadline) int {
		return cmp.Or(cmp.Compare(a.Date, b.Date), cmp.Compare(a.Title, b.Title))
	})
}
