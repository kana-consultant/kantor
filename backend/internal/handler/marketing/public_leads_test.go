package marketing

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	"github.com/go-chi/chi/v5"
)

// newPublicLeadsRouter mounts the handler without a service: every case here
// must answer before the service is reached.
func newPublicLeadsRouter() http.Handler {
	router := chi.NewRouter()
	router.Route("/public/leads", NewPublicLeadsHandler(nil, "test-key").RegisterRoutes)
	return router
}

func postInquiry(t *testing.T, router http.Handler, ip string, body string) (int, map[string]any) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/public/leads/contact-inquiry", strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("CF-Connecting-IP", ip)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	var decoded map[string]any
	if err := json.Unmarshal(rec.Body.Bytes(), &decoded); err != nil {
		t.Fatalf("response is not JSON: %q", rec.Body.String())
	}
	return rec.Code, decoded
}

func TestContactInquiryRejectsInvalidJSON(t *testing.T) {
	code, body := postInquiry(t, newPublicLeadsRouter(), "203.0.113.1", `{"name":`)
	if code != http.StatusBadRequest || body["ok"] != false || body["error"] == nil {
		t.Fatalf("got %d %v, want 400 {ok:false,error}", code, body)
	}
}

func TestContactInquiryHoneypotIsAcceptedAndDropped(t *testing.T) {
	// A nil service would panic if the bot submission were stored.
	code, body := postInquiry(t, newPublicLeadsRouter(), "203.0.113.2",
		`{"name":"Bot","company":"Spam","problem":"x","email":"bot@example.com","website":"http://spam.example"}`)
	if code != http.StatusOK || body["ok"] != true {
		t.Fatalf("got %d %v, want 200 {ok:true}", code, body)
	}
}

func TestContactInquiryReportsMissingFieldsByName(t *testing.T) {
	code, body := postInquiry(t, newPublicLeadsRouter(), "203.0.113.3",
		`{"name":"  ","company":"Acme","problem":"","email":"not-an-email"}`)
	if code != http.StatusUnprocessableEntity || body["ok"] != false {
		t.Fatalf("got %d %v, want 422", code, body)
	}
	got := body["missing"]
	want := []any{"name", "problem", "email"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("missing = %v, want %v", got, want)
	}
	if strings.Contains(toJSON(body), "not-an-email") {
		t.Fatalf("response echoes a submitted value: %v", body)
	}
}

func TestContactInquiryNeedsEmailOrWhatsApp(t *testing.T) {
	code, body := postInquiry(t, newPublicLeadsRouter(), "203.0.113.4",
		`{"name":"Rina","company":"Acme","problem":"Need help"}`)
	if code != http.StatusUnprocessableEntity {
		t.Fatalf("got %d, want 422", code)
	}
	if want := []any{"email", "whatsapp"}; !reflect.DeepEqual(body["missing"], want) {
		t.Fatalf("missing = %v, want %v", body["missing"], want)
	}
}

func TestContactInquiryRejectsOverlongRequiredField(t *testing.T) {
	code, body := postInquiry(t, newPublicLeadsRouter(), "203.0.113.5",
		`{"name":"`+strings.Repeat("a", 121)+`","company":"Acme","problem":"Need help","whatsapp":"0812"}`)
	if code != http.StatusUnprocessableEntity {
		t.Fatalf("got %d, want 422", code)
	}
	if want := []any{"name", "whatsapp"}; !reflect.DeepEqual(body["missing"], want) {
		t.Fatalf("missing = %v, want %v", body["missing"], want)
	}
}

func TestContactInquiryRateLimitsPerVisitor(t *testing.T) {
	router := newPublicLeadsRouter()
	for i := 0; i < publicInquiryMaxRequests; i++ {
		if code, _ := postInquiry(t, router, "198.51.100.7", `{}`); code != http.StatusUnprocessableEntity {
			t.Fatalf("request %d got %d, want 422", i+1, code)
		}
	}
	code, body := postInquiry(t, router, "198.51.100.7", `{}`)
	if code != http.StatusTooManyRequests || body["ok"] != false || body["error"] == nil {
		t.Fatalf("got %d %v, want 429 {ok:false,error}", code, body)
	}
	if code, _ := postInquiry(t, router, "198.51.100.8", `{}`); code != http.StatusUnprocessableEntity {
		t.Fatalf("another visitor got %d, want 422", code)
	}
}

func TestBuildInquiryTrimsCapsAndNormalizes(t *testing.T) {
	h := NewPublicLeadsHandler(nil, "test-key")
	inquiry, missing := h.buildInquiry(contactInquiryRequest{
		Name:     "  Rina  ",
		Company:  "Acme",
		Problem:  "Need\x00 help",
		Email:    " Rina@Example.COM ",
		WhatsApp: "+62 812-3456-7890",
		Role:     strings.Repeat("r", 130),
		Wants:    []string{"training", " ", "consulting", "fde", "managed", "a", "b", "c"},
		Source:   "ai-training",
	})
	if len(missing) != 0 {
		t.Fatalf("unexpected missing %v", missing)
	}
	if inquiry.Name != "Rina" || inquiry.Problem != "Need help" {
		t.Fatalf("text not cleaned: %q %q", inquiry.Name, inquiry.Problem)
	}
	if inquiry.Email != "rina@example.com" || inquiry.WhatsApp != "+6281234567890" {
		t.Fatalf("contact not normalized: %q %q", inquiry.Email, inquiry.WhatsApp)
	}
	if len([]rune(inquiry.Role)) != 120 {
		t.Fatalf("role not capped: %d", len([]rune(inquiry.Role)))
	}
	if len(inquiry.Wants) != 6 || inquiry.Wants[1] != "consulting" {
		t.Fatalf("wants = %v, want 6 non-empty items", inquiry.Wants)
	}
}

func TestHashIPIsKeyedAndStable(t *testing.T) {
	a := NewPublicLeadsHandler(nil, "key-a")
	b := NewPublicLeadsHandler(nil, "key-b")
	if a.hashIP("203.0.113.9") != a.hashIP("203.0.113.9") {
		t.Fatal("hash is not stable")
	}
	if a.hashIP("203.0.113.9") == b.hashIP("203.0.113.9") {
		t.Fatal("hash does not depend on the key")
	}
	if got := a.hashIP("203.0.113.9"); len(got) != 32 || strings.Contains(got, "203") {
		t.Fatalf("unexpected hash %q", got)
	}
}

func toJSON(value any) string {
	raw, _ := json.Marshal(value)
	return string(raw)
}
