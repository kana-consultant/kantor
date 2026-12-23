package marketing

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
	"github.com/go-playground/validator/v10"

	platformmiddleware "github.com/kana-consultant/kantor/backend/internal/middleware"
	marketingservice "github.com/kana-consultant/kantor/backend/internal/service/marketing"
)

// PublicLeadsHandler serves the unauthenticated lead intake used by the
// tenant's public website (POST /api/v1/public/leads/contact-inquiry). The
// tenant comes from the Host header like every other API route.
//
// The response shapes follow the website's contract, not the usual API
// envelope: {"ok":true}, {"ok":false,"error":...} or {"ok":false,"missing":[...]}.
// Submitted values are never echoed back.
type PublicLeadsHandler struct {
	service   *marketingservice.LeadsService
	validator *validator.Validate
	ipHashKey []byte
	// emailDomains drops addresses whose domain cannot receive mail.
	emailDomains *emailDomainChecker
}

const (
	publicInquiryMaxBody     = 64 << 10
	publicInquiryMaxRequests = 5
	publicInquiryWindow      = 10 * time.Minute
)

// NewPublicLeadsHandler builds the handler. ipHashKey keys the HMAC that turns
// the client IP into the stored hash, so the hash cannot be reversed by
// enumerating the IPv4 space.
func NewPublicLeadsHandler(service *marketingservice.LeadsService, ipHashKey string) *PublicLeadsHandler {
	return &PublicLeadsHandler{
		service:      service,
		validator:    newValidator(),
		ipHashKey:    []byte("lead-intake:" + ipHashKey),
		emailDomains: newEmailDomainChecker(&net.Resolver{PreferGo: true}),
	}
}

func (h *PublicLeadsHandler) RegisterRoutes(router chi.Router) {
	router.With(
		platformmiddleware.MaxBodySize(publicInquiryMaxBody),
		platformmiddleware.NewKeyedRateLimit(publicInquiryMaxRequests, publicInquiryWindow, publicClientIP,
			func(w http.ResponseWriter, _ int) {
				writeInquiryJSON(w, http.StatusTooManyRequests, map[string]any{
					"ok":    false,
					"error": "Too many submissions. Please try again later.",
				})
			}),
	).Post("/contact-inquiry", h.contactInquiry)
}

type contactInquiryRequest struct {
	Name     string `json:"name"`
	Company  string `json:"company"`
	Problem  string `json:"problem"`
	Email    string `json:"email"`
	WhatsApp string `json:"whatsapp"`

	Role     string   `json:"role"`
	Size     string   `json:"size"`
	Industry string   `json:"industry"`
	Wants    []string `json:"wants"`
	Timing   string   `json:"timing"`
	Notes    string   `json:"notes"`
	Source   string   `json:"source"`

	Participants string   `json:"participants"`
	Topics       []string `json:"topics"`
	Level        string   `json:"level"`
	Format       string   `json:"format"`
	City         string   `json:"city"`
	TargetTime   string   `json:"targetTime"`
	Budget       string   `json:"budget"`

	// Website is the honeypot: real visitors never see the field.
	Website string `json:"website"`
}

var whatsappPattern = regexp.MustCompile(`^\+?[0-9]{6,20}$`)

func (h *PublicLeadsHandler) contactInquiry(w http.ResponseWriter, r *http.Request) {
	var request contactInquiryRequest
	if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
		writeInquiryJSON(w, http.StatusBadRequest, map[string]any{"ok": false, "error": "Invalid JSON body"})
		return
	}

	if cleanText(request.Website) != "" {
		writeInquiryJSON(w, http.StatusOK, map[string]any{"ok": true})
		return
	}

	inquiry, missing := h.buildInquiry(request)
	// Checked last, so an incomplete form costs no DNS lookup.
	if len(missing) == 0 && inquiry.Email != "" && !h.emailDomains.Accepts(r.Context(), inquiry.Email) {
		missing = append(missing, "email")
	}
	if len(missing) > 0 {
		writeInquiryJSON(w, http.StatusUnprocessableEntity, map[string]any{"ok": false, "missing": missing})
		return
	}
	inquiry.IPHash = h.hashIP(publicClientIP(r))
	inquiry.UserAgent = capText(cleanText(r.UserAgent()), 400)

	if _, err := h.service.SubmitPublicInquiry(r.Context(), inquiry); err != nil {
		status := http.StatusInternalServerError
		if errors.Is(err, marketingservice.ErrLeadIntakeUnavailable) {
			status = http.StatusServiceUnavailable
		}
		slog.ErrorContext(r.Context(), "public lead intake failed", "error", err)
		writeInquiryJSON(w, status, map[string]any{"ok": false, "error": "Inquiry could not be saved"})
		return
	}

	writeInquiryJSON(w, http.StatusOK, map[string]any{"ok": true})
}

// buildInquiry trims and caps every field. Required fields that are empty or
// over their cap, and a contact that is missing or malformed, are reported by
// field name; optional fields over their cap are cut to it.
func (h *PublicLeadsHandler) buildInquiry(request contactInquiryRequest) (marketingservice.PublicInquiry, []string) {
	missing := make([]string, 0)
	required := func(field, value string, limit int) string {
		value = cleanText(value)
		if value == "" || utf8.RuneCountInString(value) > limit {
			missing = append(missing, field)
		}
		return value
	}

	inquiry := marketingservice.PublicInquiry{
		Name:    required("name", request.Name, 120),
		Company: required("company", request.Company, 160),
		Problem: required("problem", request.Problem, 4000),

		Role:     capText(cleanText(request.Role), 120),
		Size:     capText(cleanText(request.Size), 40),
		Industry: capText(cleanText(request.Industry), 120),
		Wants:    capList(request.Wants, 6, 80),
		Timing:   capText(cleanText(request.Timing), 60),
		Notes:    capText(cleanText(request.Notes), 4000),
		Source:   capText(cleanText(request.Source), 60),

		Participants: capText(cleanText(request.Participants), 40),
		Topics:       capList(request.Topics, 8, 80),
		Level:        capText(cleanText(request.Level), 40),
		Format:       capText(cleanText(request.Format), 40),
		City:         capText(cleanText(request.City), 80),
		TargetTime:   capText(cleanText(request.TargetTime), 40),
		Budget:       capText(cleanText(request.Budget), 40),
	}

	email := cleanText(request.Email)
	whatsapp := cleanText(request.WhatsApp)
	switch {
	case email == "" && whatsapp == "":
		missing = append(missing, "email", "whatsapp")
	default:
		if email != "" {
			if utf8.RuneCountInString(email) > 200 || h.validator.Var(email, "email") != nil {
				missing = append(missing, "email")
			} else {
				inquiry.Email = strings.ToLower(email)
			}
		}
		if whatsapp != "" {
			normalized := normalizeWhatsApp(whatsapp)
			if utf8.RuneCountInString(whatsapp) > 40 || !whatsappPattern.MatchString(normalized) {
				missing = append(missing, "whatsapp")
			} else {
				inquiry.WhatsApp = normalized
			}
		}
	}

	return inquiry, missing
}

func (h *PublicLeadsHandler) hashIP(ip string) string {
	if ip == "" {
		return ""
	}
	mac := hmac.New(sha256.New, h.ipHashKey)
	mac.Write([]byte(ip))
	return hex.EncodeToString(mac.Sum(nil))[:32]
}

// publicClientIP keys the rate limit and the stored hash. Behind Cloudflare
// every request reaches the origin from a Cloudflare edge address, so the
// visitor's own address in CF-Connecting-IP is preferred when present.
func publicClientIP(r *http.Request) string {
	if value := strings.TrimSpace(r.Header.Get("CF-Connecting-IP")); value != "" {
		if ip := net.ParseIP(value); ip != nil {
			return ip.String()
		}
	}
	return platformmiddleware.ClientIPFromRequest(r)
}

func normalizeWhatsApp(value string) string {
	return strings.Map(func(r rune) rune {
		switch r {
		case ' ', '-', '(', ')', '.':
			return -1
		}
		return r
	}, value)
}

// cleanText trims and drops NUL bytes, which PostgreSQL text rejects.
func cleanText(value string) string {
	return strings.TrimSpace(strings.ReplaceAll(value, "\x00", ""))
}

func capText(value string, limit int) string {
	if utf8.RuneCountInString(value) <= limit {
		return value
	}
	return strings.TrimSpace(string([]rune(value)[:limit]))
}

func capList(values []string, maxItems int, itemLimit int) []string {
	out := make([]string, 0, len(values))
	for _, value := range values {
		if len(out) == maxItems {
			break
		}
		if item := capText(cleanText(value), itemLimit); item != "" {
			out = append(out, item)
		}
	}
	return out
}

func writeInquiryJSON(w http.ResponseWriter, status int, body map[string]any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}
