package marketing

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/kana-consultant/kantor/backend/internal/model"
	marketingrepo "github.com/kana-consultant/kantor/backend/internal/repository/marketing"
	notificationsrepo "github.com/kana-consultant/kantor/backend/internal/repository/notifications"
)

type fakeFollowUpRepo struct {
	leadsRepository
	leads  []marketingrepo.IdleLead
	cutoff time.Time
	marked []string
}

func (f *fakeFollowUpRepo) ListLeadsToRemind(_ context.Context, idleBefore time.Time) ([]marketingrepo.IdleLead, error) {
	f.cutoff = idleBefore
	return f.leads, nil
}

func (f *fakeFollowUpRepo) MarkLeadsReminded(_ context.Context, leadIDs []string, _ time.Time) error {
	f.marked = leadIDs
	return nil
}

type fakeFollowUpAuth struct {
	setting model.LeadFollowUpSetting
	viewers []string
	editors []string
}

func (f fakeFollowUpAuth) ListUserIDsByPermission(_ context.Context, permission string) ([]string, error) {
	if permission == "marketing:leads:view" {
		return f.viewers, nil
	}
	return f.editors, nil
}

func (f fakeFollowUpAuth) ListUserReminderRecipients(_ context.Context, userIDs []string) ([]model.ReimbursementReminderRecipient, error) {
	phone := "628111"
	recipients := make([]model.ReimbursementReminderRecipient, 0, len(userIDs))
	for _, userID := range userIDs {
		recipient := model.ReimbursementReminderRecipient{UserID: userID, UserName: "Nama " + userID}
		if userID != "no-phone" {
			recipient.Phone = &phone
		}
		recipients = append(recipients, recipient)
	}
	return recipients, nil
}

func (f fakeFollowUpAuth) GetLeadFollowUpSetting(context.Context) (model.LeadFollowUpSetting, error) {
	return f.setting, nil
}

type fakeFollowUpNotifications struct {
	sent []notificationsrepo.CreateParams
}

func (f *fakeFollowUpNotifications) CreateMany(_ context.Context, params []notificationsrepo.CreateParams) error {
	f.sent = append(f.sent, params...)
	return nil
}

type fakeFollowUpWhatsApp struct{ messages []string }

func (f *fakeFollowUpWhatsApp) QuickSend(_ context.Context, _ string, message string) error {
	f.messages = append(f.messages, message)
	return nil
}

func TestRunFollowUpReminder(t *testing.T) {
	t.Parallel()

	friday := time.Date(2026, 12, 25, 9, 5, 0, 0, time.Local)
	owner, outsider, company := "sales", "outsider", "Toko Maju"
	repo := &fakeFollowUpRepo{leads: []marketingrepo.IdleLead{
		{ID: "l1", Name: "Budi", CompanyName: &company, LastActivityAt: friday.AddDate(0, 0, -5), OwnerUserID: &owner},
		{ID: "l2", Name: "Sari", LastActivityAt: friday.AddDate(0, 0, -4)},
		// The owner cannot open leads, so this one goes to the editors too.
		{ID: "l3", Name: "Tono", LastActivityAt: friday.AddDate(0, 0, -3), OwnerUserID: &outsider},
	}}
	auth := fakeFollowUpAuth{
		setting: model.LeadFollowUpSetting{Enabled: true, IdleDays: 3, Channels: model.LeadFollowUpChannels{InApp: true, WhatsApp: true}},
		viewers: []string{"sales", "manager", "no-phone"},
		editors: []string{"manager", "no-phone"},
	}
	notifications, whatsApp := &fakeFollowUpNotifications{}, &fakeFollowUpWhatsApp{}
	service := NewLeadsService(repo, auth, notifications)
	service.SetWhatsApp(whatsApp)

	if err := service.RunFollowUpReminder(context.Background(), friday); err != nil {
		t.Fatalf("RunFollowUpReminder() error = %v", err)
	}
	if want := time.Date(2026, 12, 23, 0, 0, 0, 0, time.Local); !repo.cutoff.Equal(want) {
		t.Errorf("cutoff = %v, want %v (idle three calendar days)", repo.cutoff, want)
	}
	if len(repo.marked) != 3 {
		t.Errorf("marked = %v, want all three leads", repo.marked)
	}
	titles := map[string]string{}
	for _, sent := range notifications.sent {
		titles[sent.UserID] = sent.Title + "|" + sent.Message
	}
	if len(titles) != 3 || titles["sales"] != "1 lead perlu di-follow-up|Budi (Toko Maju, diam 5 hari)." ||
		titles["manager"] != "2 lead perlu di-follow-up|Sari (diam 4 hari), Tono (diam 3 hari)." {
		t.Errorf("notifications = %v", titles)
	}
	if len(whatsApp.messages) != 2 {
		t.Errorf("WhatsApp messages = %d, want 2 (one person has no number)", len(whatsApp.messages))
	}
}

func TestRunFollowUpReminderStaysQuiet(t *testing.T) {
	t.Parallel()

	on := model.LeadFollowUpSetting{Enabled: true, IdleDays: 3, Channels: model.LeadFollowUpChannels{InApp: true}}
	off := on
	off.Enabled = false
	cases := map[string]struct {
		setting model.LeadFollowUpSetting
		now     time.Time
	}{
		"weekend":        {on, time.Date(2026, 12, 26, 9, 5, 0, 0, time.Local)},
		"before nine":    {on, time.Date(2026, 12, 25, 8, 55, 0, 0, time.Local)},
		"in the evening": {on, time.Date(2026, 12, 25, 20, 0, 0, 0, time.Local)},
		"switched off":   {off, time.Date(2026, 12, 25, 9, 5, 0, 0, time.Local)},
	}
	for name, tc := range cases {
		repo := &fakeFollowUpRepo{leads: []marketingrepo.IdleLead{{ID: "l1", Name: "Budi"}}}
		notifications := &fakeFollowUpNotifications{}
		service := NewLeadsService(repo, fakeFollowUpAuth{setting: tc.setting, viewers: []string{"a"}, editors: []string{"a"}}, notifications)
		if err := service.RunFollowUpReminder(context.Background(), tc.now); err != nil || len(notifications.sent) != 0 || repo.marked != nil {
			t.Errorf("%s: err = %v, sent = %d, marked = %v", name, err, len(notifications.sent), repo.marked)
		}
	}
}

func TestMarkFollowUp(t *testing.T) {
	t.Parallel()

	today := time.Date(2026, 12, 25, 0, 0, 0, 0, time.Local)
	open := model.Lead{PipelineStatus: "contacted", LastActivityAt: time.Date(2026, 12, 22, 23, 59, 0, 0, time.Local)}
	markFollowUp(&open, today, 3)
	if open.IdleDays != 3 || !open.NeedsFollowUp {
		t.Errorf("open lead = %d days, %v", open.IdleDays, open.NeedsFollowUp)
	}
	won := model.Lead{PipelineStatus: "won", LastActivityAt: today.AddDate(0, -1, 0)}
	markFollowUp(&won, today, 3)
	if won.IdleDays != 0 || won.NeedsFollowUp {
		t.Errorf("a won lead needs nothing, got %d days, %v", won.IdleDays, won.NeedsFollowUp)
	}
}

func TestFollowUpNamesCutsLongLists(t *testing.T) {
	t.Parallel()

	leads := make([]marketingrepo.IdleLead, 5)
	for index := range leads {
		leads[index].Name = "Lead"
	}
	if got := followUpNames(leads, time.Now()); !strings.HasSuffix(got, "dan 2 lainnya") {
		t.Errorf("followUpNames() = %q", got)
	}
}
