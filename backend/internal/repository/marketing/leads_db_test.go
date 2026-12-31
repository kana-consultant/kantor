package marketing

import (
	"testing"

	marketingdto "github.com/kana-consultant/kantor/backend/internal/dto/marketing"
)

// Every shared lead source passes leads_source_channel_check, so the list and
// the constraint cannot drift apart unnoticed.
func TestLeadSourcesAreAcceptedByTheDatabase(t *testing.T) {
	env := newCampaignTestEnv(t)
	repo := NewLeadsRepository(env.tx)
	phone := "081234567890"
	for _, source := range marketingdto.LeadSources {
		lead, err := repo.CreateLead(env.ctx, UpsertLeadParams{
			Name:           "Lead " + source,
			Phone:          &phone,
			SourceChannel:  source,
			PipelineStatus: "new",
			CreatedBy:      env.tenants[0].userID,
		})
		if err != nil {
			t.Fatalf("source %q rejected by the database: %v", source, err)
		}
		if lead.SourceChannel != source {
			t.Errorf("source = %q, want %q", lead.SourceChannel, source)
		}
	}
}
