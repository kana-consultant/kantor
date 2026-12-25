package marketing

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/kana-consultant/kantor/backend/internal/dto"
	"github.com/kana-consultant/kantor/backend/internal/model"
	marketingrepo "github.com/kana-consultant/kantor/backend/internal/repository/marketing"
	notificationsrepo "github.com/kana-consultant/kantor/backend/internal/repository/notifications"
)

// Reminders go out on weekdays from 09:00. The window is wide so a server that
// was down at nine still sends them; a lead is only reminded once per period.
const (
	followUpFromHour  = 9
	followUpUntilHour = 16
	followUpNamesMax  = 3
)

type leadsWhatsApp interface {
	QuickSend(ctx context.Context, phone string, message string) error
}

// SetWhatsApp enables the WhatsApp channel of the follow-up reminder.
func (s *LeadsService) SetWhatsApp(sender leadsWhatsApp) {
	s.whatsapp = sender
}

func (s *LeadsService) today() time.Time {
	return startOfDay(s.now())
}

func startOfDay(at time.Time) time.Time {
	year, month, day := at.In(time.Local).Date()
	return time.Date(year, month, day, 0, 0, 0, 0, time.Local)
}

// followUpCutoff is the moment before which the last activity must lie for a
// lead to be idle for idleDays calendar days.
func followUpCutoff(today time.Time, idleDays int) time.Time {
	return today.AddDate(0, 0, 1-idleDays)
}

// followUpIdleDays falls back to the default: a broken setting must not hide
// the leads themselves.
func (s *LeadsService) followUpIdleDays(ctx context.Context) int {
	if s.authRepo != nil {
		setting, err := s.authRepo.GetLeadFollowUpSetting(ctx)
		if err == nil {
			return setting.IdleDays
		}
		slog.ErrorContext(ctx, "load lead follow-up setting", "error", err)
	}
	return model.LeadFollowUpDefaultIdleDays
}

func markFollowUp(lead *model.Lead, today time.Time, idleDays int) {
	lead.IdleDays, lead.NeedsFollowUp = 0, false
	if lead.PipelineStatus == "won" || lead.PipelineStatus == "lost" {
		return
	}
	lead.IdleDays = idleDaysOn(today, lead.LastActivityAt)
	lead.NeedsFollowUp = lead.IdleDays >= idleDays
}

func idleDaysOn(today time.Time, lastActivity time.Time) int {
	// Rounded, so a day of 23 or 25 hours still counts as one.
	return max(0, int((today.Sub(startOfDay(lastActivity))+12*time.Hour)/(24*time.Hour)))
}

func (s *LeadsService) withFollowUp(ctx context.Context, lead model.Lead, err error) (model.Lead, error) {
	if err != nil {
		return model.Lead{}, mapLeadError(err)
	}
	markFollowUp(&lead, s.today(), s.followUpIdleDays(ctx))
	return lead, nil
}

// FollowUpsOf lists a person's quiet leads for the today page. withUnassigned
// adds the count of quiet leads nobody owns.
func (s *LeadsService) FollowUpsOf(ctx context.Context, userID string, limit int, withUnassigned bool) (dto.TodayLeads, error) {
	idleDays, today := s.followUpIdleDays(ctx), s.today()
	cutoff := followUpCutoff(today, idleDays)
	leads, total, err := s.repo.ListIdleLeadsOf(ctx, userID, cutoff, limit)
	if err != nil {
		return dto.TodayLeads{}, err
	}
	result := dto.TodayLeads{IdleDays: idleDays, Count: total, Items: make([]dto.TodayLead, 0, len(leads))}
	for _, lead := range leads {
		result.Items = append(result.Items, dto.TodayLead{
			ID: lead.ID, Name: lead.Name, CompanyName: lead.CompanyName, Status: lead.Status,
			IdleDays: idleDaysOn(today, lead.LastActivityAt),
		})
	}
	if withUnassigned {
		if result.UnassignedCount, err = s.repo.CountUnassignedIdleLeads(ctx, cutoff); err != nil {
			return dto.TodayLeads{}, err
		}
	}
	return result, nil
}

// RunFollowUpReminder tells each salesperson which of their leads went quiet:
// one message per person, and the same lead again only after another idle
// period. Leads without an owner go to everyone who can edit leads.
func (s *LeadsService) RunFollowUpReminder(ctx context.Context, now time.Time) error {
	local := now.In(time.Local)
	if local.Weekday() == time.Saturday || local.Weekday() == time.Sunday || local.Hour() < followUpFromHour || local.Hour() >= followUpUntilHour {
		return nil
	}
	setting, err := s.authRepo.GetLeadFollowUpSetting(ctx)
	if err != nil {
		return err
	}
	if !setting.Enabled || (!setting.Channels.InApp && !setting.Channels.WhatsApp) {
		return nil
	}

	today := startOfDay(now)
	leads, err := s.repo.ListLeadsToRemind(ctx, followUpCutoff(today, setting.IdleDays))
	if err != nil || len(leads) == 0 {
		return err
	}
	viewers, err := s.authRepo.ListUserIDsByPermission(ctx, "marketing:leads:view")
	if err != nil {
		return err
	}
	editors, err := s.authRepo.ListUserIDsByPermission(ctx, "marketing:leads:edit")
	if err != nil {
		return err
	}
	digests := groupLeadsByRecipient(leads, viewers, editors)
	if len(digests) == 0 {
		return nil
	}

	// Marked first: if sending fails halfway, nobody is reminded again every
	// five minutes.
	ids := make([]string, 0, len(leads))
	for _, lead := range leads {
		ids = append(ids, lead.ID)
	}
	if err := s.repo.MarkLeadsReminded(ctx, ids, now); err != nil {
		return err
	}

	var failures []error
	if setting.Channels.InApp && s.notificationsService != nil {
		params := make([]notificationsrepo.CreateParams, 0, len(digests))
		for _, digest := range digests {
			params = append(params, followUpNotification(digest, today))
		}
		if err := s.notificationsService.CreateMany(ctx, params); err != nil {
			failures = append(failures, err)
		}
	}
	if setting.Channels.WhatsApp && s.whatsapp != nil {
		failures = append(failures, s.sendFollowUpWhatsApp(ctx, digests, today))
	}
	return errors.Join(failures...)
}

type followUpDigest struct {
	UserID string
	Leads  []marketingrepo.IdleLead
}

// groupLeadsByRecipient keeps the order of the leads (longest idle first).
func groupLeadsByRecipient(leads []marketingrepo.IdleLead, viewers []string, editors []string) []followUpDigest {
	canView := make(map[string]bool, len(viewers))
	for _, userID := range viewers {
		canView[userID] = true
	}
	digests := make([]followUpDigest, 0)
	position := make(map[string]int)
	add := func(userID string, lead marketingrepo.IdleLead) {
		index, known := position[userID]
		if !known {
			index = len(digests)
			position[userID] = index
			digests = append(digests, followUpDigest{UserID: userID})
		}
		digests[index].Leads = append(digests[index].Leads, lead)
	}
	for _, lead := range leads {
		if lead.OwnerUserID != nil && canView[*lead.OwnerUserID] {
			add(*lead.OwnerUserID, lead)
			continue
		}
		for _, userID := range uniqueNotificationUserIDs(editors) {
			add(userID, lead)
		}
	}
	return digests
}

func followUpNotification(digest followUpDigest, today time.Time) notificationsrepo.CreateParams {
	referenceType := "lead_follow_up"
	return notificationsrepo.CreateParams{
		UserID:        digest.UserID,
		Type:          "marketing.lead.follow_up",
		Title:         fmt.Sprintf("%d lead perlu di-follow-up", len(digest.Leads)),
		Message:       followUpNames(digest.Leads, today) + ".",
		ReferenceType: &referenceType,
	}
}

// followUpNames reads "Budi (Toko Maju, diam 5 hari), Sari (diam 4 hari), dan
// 3 lainnya".
func followUpNames(leads []marketingrepo.IdleLead, today time.Time) string {
	parts := make([]string, 0, followUpNamesMax+1)
	for index, lead := range leads {
		if index == followUpNamesMax {
			parts = append(parts, fmt.Sprintf("dan %d lainnya", len(leads)-followUpNamesMax))
			break
		}
		detail := fmt.Sprintf("diam %d hari", idleDaysOn(today, lead.LastActivityAt))
		if lead.CompanyName != nil && strings.TrimSpace(*lead.CompanyName) != "" {
			detail = strings.TrimSpace(*lead.CompanyName) + ", " + detail
		}
		parts = append(parts, fmt.Sprintf("%s (%s)", lead.Name, detail))
	}
	return strings.Join(parts, ", ")
}

func (s *LeadsService) sendFollowUpWhatsApp(ctx context.Context, digests []followUpDigest, today time.Time) error {
	byUser := make(map[string]followUpDigest, len(digests))
	userIDs := make([]string, 0, len(digests))
	for _, digest := range digests {
		byUser[digest.UserID] = digest
		userIDs = append(userIDs, digest.UserID)
	}
	recipients, err := s.authRepo.ListUserReminderRecipients(ctx, userIDs)
	if err != nil {
		return err
	}
	for _, recipient := range recipients {
		if recipient.Phone == nil || strings.TrimSpace(*recipient.Phone) == "" {
			continue
		}
		digest := byUser[recipient.UserID]
		message := fmt.Sprintf("Halo %s, ada %d lead yang perlu di-follow-up: %s.\n\nBuka menu Marketing > Leads di KANTOR.",
			recipient.UserName, len(digest.Leads), followUpNames(digest.Leads, today))
		// One wrong number must not stop the others.
		if err := s.whatsapp.QuickSend(ctx, *recipient.Phone, message); err != nil {
			slog.WarnContext(ctx, "send lead follow-up reminder over WhatsApp", "user_id", recipient.UserID, "error", err)
		}
	}
	return nil
}
