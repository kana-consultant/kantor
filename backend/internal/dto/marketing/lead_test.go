package marketing

import "testing"

func TestLeadSources(t *testing.T) {
	v := testValidator()
	valid := func(source string) error {
		return v.Struct(CreateLeadRequest{Name: "Example Lead", SourceChannel: source, PipelineStatus: "new"})
	}

	// Existing rows use these; removing one would block editing those leads.
	for _, source := range []string{"whatsapp", "email", "instagram", "facebook", "website", "referral", "cold_reach", "other"} {
		if err := valid(source); err != nil {
			t.Errorf("source %q must stay valid: %v", source, err)
		}
	}
	for _, source := range LeadSources {
		if err := valid(source); err != nil {
			t.Errorf("source %q rejected: %v", source, err)
		}
		if err := v.Struct(ListLeadsQuery{SourceChannel: source}); err != nil {
			t.Errorf("filter on source %q rejected: %v", source, err)
		}
	}
	for _, source := range []string{"", "LinkedIn", "carrier_pigeon"} {
		if err := valid(source); err == nil {
			t.Errorf("source %q must be rejected", source)
		}
	}
	if err := v.Struct(ListLeadsQuery{}); err != nil {
		t.Errorf("a list without a source filter must be valid: %v", err)
	}
}
