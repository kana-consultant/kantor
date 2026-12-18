package marketing

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"

	"github.com/kana-consultant/kantor/backend/internal/model"
	marketingrepo "github.com/kana-consultant/kantor/backend/internal/repository/marketing"
)

// ErrLeadIntakeUnavailable means the tenant has no user a website lead can be
// recorded under, so the inquiry cannot be stored.
var ErrLeadIntakeUnavailable = errors.New("lead intake has no owner user")

// PublicInquiry is a validated, trimmed submission of the public website
// contact form. Optional fields are "" or nil when not sent.
type PublicInquiry struct {
	Name     string
	Company  string
	Problem  string
	Email    string
	WhatsApp string

	Role     string
	Size     string
	Industry string
	Wants    []string
	Timing   string
	Notes    string
	Source   string

	Participants string
	Topics       []string
	Level        string
	Format       string
	City         string
	TargetTime   string
	Budget       string

	IPHash    string
	UserAgent string
}

// SubmitPublicInquiry stores a website inquiry as a new "website" lead and
// tells the users who can see leads. A notification failure does not fail the
// submission: the lead is already stored.
func (s *LeadsService) SubmitPublicInquiry(ctx context.Context, inquiry PublicInquiry) (model.Lead, error) {
	ownerID, err := s.repo.ResolveIntakeOwnerID(ctx)
	if err != nil {
		return model.Lead{}, err
	}
	if ownerID == "" {
		return model.Lead{}, ErrLeadIntakeUnavailable
	}

	meta, err := json.Marshal(inquiryMeta(inquiry))
	if err != nil {
		return model.Lead{}, err
	}

	notes := inquiryNotes(inquiry)
	params := marketingrepo.UpsertLeadParams{
		Name:           inquiry.Name,
		Phone:          optionalText(inquiry.WhatsApp),
		Email:          optionalText(inquiry.Email),
		SourceChannel:  "website",
		PipelineStatus: "new",
		Notes:          &notes,
		CompanyName:    optionalText(inquiry.Company),
		CreatedBy:      ownerID,
		IntakeMeta:     meta,
	}

	lead, err := s.repo.CreateLead(ctx, params)
	if err != nil {
		return model.Lead{}, mapLeadError(err)
	}

	if notifyErr := s.notifyWebsiteLead(ctx, lead, inquiry.Source); notifyErr != nil {
		slog.WarnContext(ctx, "website lead notification failed", "lead_id", lead.ID, "error", notifyErr)
	}
	return lead, nil
}

func (s *LeadsService) notifyWebsiteLead(ctx context.Context, lead model.Lead, source string) error {
	if s.authRepo == nil || s.notificationsService == nil {
		return nil
	}
	recipients, err := s.authRepo.ListUserIDsByPermission(ctx, "marketing:leads:view")
	if err != nil {
		return err
	}

	who := lead.Name
	if lead.CompanyName != nil && *lead.CompanyName != "" {
		who = fmt.Sprintf("%s (%s)", lead.Name, *lead.CompanyName)
	}
	message := who + " mengisi form website."
	if source != "" {
		message = fmt.Sprintf("%s mengisi form website: %s.", who, source)
	}
	return sendNotifications(ctx, s.notificationsService, recipients,
		"marketing.lead.website", "Lead baru dari website", message, "lead", &lead.ID)
}

// inquiryNotes renders the submission as the lead's notes, in the order a
// salesperson reads it: what they need first, then who they are.
func inquiryNotes(in PublicInquiry) string {
	var b strings.Builder
	source := in.Source
	if source == "" {
		source = "contact"
	}
	fmt.Fprintf(&b, "[Form website: %s]\n\n", source)
	b.WriteString("Kebutuhan / masalah:\n")
	b.WriteString(in.Problem)
	b.WriteString("\n")

	lines := []struct{ label, value string }{
		{"Jabatan", in.Role},
		{"Ukuran perusahaan", in.Size},
		{"Industri", in.Industry},
		{"Minat", strings.Join(in.Wants, ", ")},
		{"Timing", in.Timing},
		{"Jumlah peserta", in.Participants},
		{"Topik", strings.Join(in.Topics, ", ")},
		{"Level", in.Level},
		{"Format", in.Format},
		{"Kota", in.City},
		{"Target waktu", in.TargetTime},
		{"Budget", in.Budget},
	}
	wroteHeader := false
	for _, line := range lines {
		if line.value == "" {
			continue
		}
		if !wroteHeader {
			b.WriteString("\n")
			wroteHeader = true
		}
		fmt.Fprintf(&b, "%s: %s\n", line.label, line.value)
	}

	if in.Notes != "" {
		b.WriteString("\nCatatan tambahan:\n")
		b.WriteString(in.Notes)
		b.WriteString("\n")
	}
	return strings.TrimRight(b.String(), "\n")
}

func inquiryMeta(in PublicInquiry) map[string]any {
	answers := map[string]any{}
	put := func(key, value string) {
		if value != "" {
			answers[key] = value
		}
	}
	put("role", in.Role)
	put("size", in.Size)
	put("industry", in.Industry)
	put("timing", in.Timing)
	put("participants", in.Participants)
	put("level", in.Level)
	put("format", in.Format)
	put("city", in.City)
	put("target_time", in.TargetTime)
	put("budget", in.Budget)
	if len(in.Wants) > 0 {
		answers["wants"] = in.Wants
	}
	if len(in.Topics) > 0 {
		answers["topics"] = in.Topics
	}

	return map[string]any{
		"channel":    "website_form",
		"source":     in.Source,
		"ip_hash":    in.IPHash,
		"user_agent": in.UserAgent,
		"answers":    answers,
	}
}

func optionalText(value string) *string {
	if value == "" {
		return nil
	}
	return &value
}
