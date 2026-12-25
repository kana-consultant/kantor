package operational

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/kana-consultant/kantor/backend/internal/model"
	notificationsrepo "github.com/kana-consultant/kantor/backend/internal/repository/notifications"
	operationalrepo "github.com/kana-consultant/kantor/backend/internal/repository/operational"
)

type fakeTrackerReminderRepo struct {
	cfg model.TrackerReminderConfig
}

func (f *fakeTrackerReminderRepo) EnsureRow(context.Context) error { return nil }
func (f *fakeTrackerReminderRepo) Get(context.Context) (model.TrackerReminderConfig, error) {
	return f.cfg, nil
}
func (f *fakeTrackerReminderRepo) Update(context.Context, operationalrepo.UpdateTrackerReminderConfigParams) (model.TrackerReminderConfig, error) {
	return f.cfg, nil
}
func (f *fakeTrackerReminderRepo) ListCandidates(context.Context, time.Time) ([]model.TrackerReminderCandidate, error) {
	return []model.TrackerReminderCandidate{{UserID: "user-1", FullName: "Budi"}}, nil
}
func (f *fakeTrackerReminderRepo) HasRecentReminder(context.Context, string, time.Time) (bool, error) {
	return false, nil
}
func (f *fakeTrackerReminderRepo) GetUserPhone(context.Context, string) (*string, error) {
	return nil, nil
}

// fakeReminderNotifications records the calls in order.
type fakeReminderNotifications struct {
	calls []string
}

func (f *fakeReminderNotifications) CreateMany(_ context.Context, params []notificationsrepo.CreateParams) error {
	for _, item := range params {
		f.calls = append(f.calls, "create "+item.UserID)
	}
	return nil
}
func (f *fakeReminderNotifications) MarkTypeRead(_ context.Context, userIDs []string, notificationType string) error {
	for _, id := range userIDs {
		f.calls = append(f.calls, "read "+notificationType+" "+id)
	}
	return nil
}

func TestTrackerReminderReplacesTheEarlierOne(t *testing.T) {
	t.Parallel()

	repo := &fakeTrackerReminderRepo{cfg: model.TrackerReminderConfig{TenantID: "tenant-1", Enabled: true, StartHour: 9, EndHour: 17, Timezone: "UTC", HeartbeatStaleMinutes: 15, NotifyInApp: true}}
	notifs := &fakeReminderNotifications{}
	service := NewTrackerReminderService(repo, notifs, nil)

	// The process starts at 09:04, so the top of the hour was missed.
	start := time.Date(2026, 7, 27, 9, 4, 0, 0, time.UTC)
	for minute := 0; minute < 50; minute++ {
		if err := service.RunReminderJobs(context.Background(), start.Add(time.Duration(minute)*time.Minute)); err != nil {
			t.Fatalf("RunReminderJobs() error = %v", err)
		}
	}
	want := []string{"read tracker_reminder user-1", "create user-1"}
	if !slices.Equal(notifs.calls, want) {
		t.Errorf("calls = %v, want %v", notifs.calls, want)
	}
}

func TestTrackerReminderWithoutInAppOnlyFiresAtTheTopOfTheHour(t *testing.T) {
	t.Parallel()

	cfg := model.TrackerReminderConfig{TenantID: "tenant-1", NotifyWhatsapp: true}
	service := NewTrackerReminderService(&fakeTrackerReminderRepo{}, &fakeReminderNotifications{}, nil)
	top := time.Date(2026, 7, 27, 9, 0, 0, 0, time.UTC)
	if service.claimHour(context.Background(), cfg, top.Add(4*time.Minute)) {
		t.Error("claimHour(09:04) = true, want false: a repeat after a restart would go unnoticed")
	}
	if !service.claimHour(context.Background(), cfg, top.Add(time.Hour)) {
		t.Error("claimHour(10:00) = false, want true")
	}
}
