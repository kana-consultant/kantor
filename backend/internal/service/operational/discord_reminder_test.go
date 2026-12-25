package operational

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/kana-consultant/kantor/backend/internal/model"
	operationalrepo "github.com/kana-consultant/kantor/backend/internal/repository/operational"
)

type fakeDiscordReminderRepo struct {
	cfg  model.DiscordReminderConfig
	rows []model.DiscordReminderTaskRow
	// sentOn is the last date passed to MarkSent.
	sentOn string
}

func (f *fakeDiscordReminderRepo) EnsureRow(ctx context.Context) error { return nil }

func (f *fakeDiscordReminderRepo) MarkSent(_ context.Context, date string) error {
	f.sentOn = date
	return nil
}

func (f *fakeDiscordReminderRepo) Get(ctx context.Context) (model.DiscordReminderConfig, error) {
	return f.cfg, nil
}

func (f *fakeDiscordReminderRepo) Update(ctx context.Context, p operationalrepo.UpdateDiscordReminderConfigParams) (model.DiscordReminderConfig, error) {
	f.cfg.Enabled = p.Enabled
	f.cfg.WebhookURL = p.WebhookURL
	f.cfg.SharedSecret = p.SharedSecret
	f.cfg.SendHour = p.SendHour
	f.cfg.WeekdaysOnly = p.WeekdaysOnly
	f.cfg.Timezone = p.Timezone
	return f.cfg, nil
}

func (f *fakeDiscordReminderRepo) ListOpenTasksByEmployee(ctx context.Context) ([]model.DiscordReminderTaskRow, error) {
	return f.rows, nil
}

func TestBuildDiscordReminderPayloadGroupsAndComputesStatus(t *testing.T) {
	t.Parallel()

	rows := []model.DiscordReminderTaskRow{
		{UserID: "u1", FullName: "Alice", TaskID: "t1", Title: "Fix bug", ProjectName: "Proj A", ColumnName: "To Do", DueDate: "2026-07-01", Priority: "high"},
		{UserID: "u1", FullName: "Alice", TaskID: "t2", Title: "Write docs", ProjectName: "Proj A", ColumnName: "In Progress", DueDate: "", Priority: "low"},
		{UserID: "u2", FullName: "Bob", TaskID: "t3", Title: "Deploy", ProjectName: "Proj B", ColumnName: "To Do", DueDate: "2026-07-31", Priority: "critical"},
	}

	payload := buildDiscordReminderPayload(rows, "2026-07-25")

	if payload.Job != "task" {
		t.Fatalf("Job = %q, want %q", payload.Job, "task")
	}
	if payload.Date != "2026-07-25" {
		t.Fatalf("Date = %q, want %q", payload.Date, "2026-07-25")
	}
	if len(payload.Employees) != 2 {
		t.Fatalf("len(Employees) = %d, want 2", len(payload.Employees))
	}

	alice := payload.Employees[0]
	if alice.KantorUserID != "u1" || alice.Name != "Alice" || len(alice.Tasks) != 2 {
		t.Fatalf("unexpected alice payload: %+v", alice)
	}
	if alice.Tasks[0].Status != discordReminderStatusOverdue {
		t.Fatalf("task 1 status = %q, want overdue", alice.Tasks[0].Status)
	}
	if alice.Tasks[1].Status != discordReminderStatusOpen {
		t.Fatalf("task 2 status = %q, want open (no due date)", alice.Tasks[1].Status)
	}

	bob := payload.Employees[1]
	if bob.KantorUserID != "u2" || len(bob.Tasks) != 1 {
		t.Fatalf("unexpected bob payload: %+v", bob)
	}
	if bob.Tasks[0].Status != discordReminderStatusOpen {
		t.Fatalf("bob task status = %q, want open (due date in future)", bob.Tasks[0].Status)
	}
}

func TestBuildDiscordReminderPayloadEmptyRows(t *testing.T) {
	t.Parallel()

	payload := buildDiscordReminderPayload(nil, "2026-07-25")
	if len(payload.Employees) != 0 {
		t.Fatalf("len(Employees) = %d, want 0", len(payload.Employees))
	}
}

func TestRunReminderJobsSkipsWhenDisabled(t *testing.T) {
	t.Parallel()

	repo := &fakeDiscordReminderRepo{cfg: model.DiscordReminderConfig{
		TenantID: "tenant-1",
		Enabled:  false,
	}}
	service := NewDiscordReminderService(repo)

	if err := service.RunReminderJobs(context.Background(), time.Now()); err != nil {
		t.Fatalf("RunReminderJobs() error = %v", err)
	}
}

func TestShouldFireOncePerTenantLocalDay(t *testing.T) {
	t.Parallel()

	monday := time.Date(2026, 7, 27, 8, 0, 0, 0, time.UTC)
	tests := []struct {
		name       string
		lastSentOn string
		now        time.Time
		want       bool
	}{
		{"top of the send hour", "2026-07-24", monday, true},
		{"later in the send hour after a restart", "2026-07-24", monday.Add(25 * time.Minute), true},
		{"between two tries", "2026-07-24", monday.Add(3 * time.Minute), false},
		{"already sent today", "2026-07-27", monday.Add(25 * time.Minute), false},
		{"after the send hour", "2026-07-24", monday.Add(time.Hour), false},
		{"weekend", "2026-07-24", monday.AddDate(0, 0, 5), false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			cfg := model.DiscordReminderConfig{TenantID: "tenant-1", Enabled: true, SendHour: 8, WeekdaysOnly: true, Timezone: "UTC", LastSentOn: tt.lastSentOn}
			service := NewDiscordReminderService(&fakeDiscordReminderRepo{cfg: cfg})
			if got := service.shouldFire(context.Background(), cfg, tt.now); got != tt.want {
				t.Fatalf("shouldFire() = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestRunReminderJobsRetriesAFailedPushThenGivesUp(t *testing.T) {
	t.Parallel()

	var pushes int
	bot := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		pushes++
		w.WriteHeader(http.StatusBadGateway)
	}))
	defer bot.Close()

	repo := &fakeDiscordReminderRepo{
		cfg:  model.DiscordReminderConfig{TenantID: "tenant-1", Enabled: true, WebhookURL: bot.URL, SendHour: 8, Timezone: "UTC"},
		rows: []model.DiscordReminderTaskRow{{UserID: "user-1", FullName: "Budi", Title: "Laporan"}},
	}
	service := NewDiscordReminderService(repo)
	start := time.Date(2026, 7, 27, 8, 0, 0, 0, time.UTC)
	for minute := 0; minute < 60; minute++ {
		if err := service.RunReminderJobs(context.Background(), start.Add(time.Duration(minute)*time.Minute)); err != nil {
			t.Fatalf("RunReminderJobs() error = %v", err)
		}
	}
	if pushes != discordReminderMaxAttempts {
		t.Errorf("pushes = %d, want %d", pushes, discordReminderMaxAttempts)
	}
	if repo.sentOn != "" {
		t.Errorf("failed digest recorded as sent on %q", repo.sentOn)
	}
}

func TestRunReminderJobsRecordsADeliveredDigest(t *testing.T) {
	t.Parallel()

	bot := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {}))
	defer bot.Close()

	repo := &fakeDiscordReminderRepo{
		cfg:  model.DiscordReminderConfig{TenantID: "tenant-1", Enabled: true, WebhookURL: bot.URL, SendHour: 8, Timezone: "UTC"},
		rows: []model.DiscordReminderTaskRow{{UserID: "user-1", FullName: "Budi", Title: "Laporan"}},
	}
	service := NewDiscordReminderService(repo)
	if err := service.RunReminderJobs(context.Background(), time.Date(2026, 7, 27, 8, 0, 0, 0, time.UTC)); err != nil {
		t.Fatalf("RunReminderJobs() error = %v", err)
	}
	if repo.sentOn != "2026-07-27" {
		t.Errorf("sentOn = %q, want 2026-07-27", repo.sentOn)
	}
}
