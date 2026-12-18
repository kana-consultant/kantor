package marketing

import (
	"strings"
	"testing"
)

func TestInquiryNotesPutsTheNeedFirstAndSkipsEmptyFields(t *testing.T) {
	notes := inquiryNotes(PublicInquiry{
		Problem: "Tim support kewalahan",
		Role:    "COO",
		Wants:   []string{"consulting", "managed"},
		Notes:   "Hubungi sore",
		Source:  "ai-consulting",
	})

	want := "[Form website: ai-consulting]\n\n" +
		"Kebutuhan / masalah:\nTim support kewalahan\n\n" +
		"Jabatan: COO\n" +
		"Minat: consulting, managed\n\n" +
		"Catatan tambahan:\nHubungi sore"
	if notes != want {
		t.Fatalf("notes =\n%s\n\nwant\n%s", notes, want)
	}
}

func TestInquiryNotesDefaultsSourceToContact(t *testing.T) {
	notes := inquiryNotes(PublicInquiry{Problem: "Butuh training"})
	if !strings.HasPrefix(notes, "[Form website: contact]") {
		t.Fatalf("notes = %q", notes)
	}
	if strings.Contains(notes, "Catatan tambahan") {
		t.Fatalf("empty notes section rendered: %q", notes)
	}
}
