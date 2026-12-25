package operational

import (
	"strings"
	"time"
)

type TrackerStartSessionRequest struct {
	Timestamp             *time.Time `json:"timestamp,omitempty"`
	TimezoneOffsetMinutes int        `json:"timezone_offset_minutes" validate:"min=-720,max=840"`
	TimezoneName          *string    `json:"timezone_name,omitempty" validate:"omitempty,max=64"`
	ExtensionVersion      *string    `json:"extension_version,omitempty" validate:"omitempty,max=32"`
}

type TrackerHeartbeatRequest struct {
	SessionID             string    `json:"session_id" validate:"required,uuid4"`
	URL                   string    `json:"url" validate:"required,url"`
	Domain                string    `json:"domain" validate:"required,max=255"`
	PageTitle             *string   `json:"page_title,omitempty" validate:"omitempty,max=500"`
	IsIdle                bool      `json:"is_idle"`
	Timestamp             time.Time `json:"timestamp" validate:"required"`
	TimezoneOffsetMinutes int       `json:"timezone_offset_minutes" validate:"min=-720,max=840"`
	TimezoneName          *string   `json:"timezone_name,omitempty" validate:"omitempty,max=64"`
	ExtensionVersion      *string   `json:"extension_version,omitempty" validate:"omitempty,max=32"`
}

// TrackerBatchEntriesRequest holds the whole offline queue of the extension. Its
// maximum matches MAX_QUEUED_ENTRIES in extension/background.js: with a lower
// one a long queue is refused every time and never empties. The entries are
// validated one by one by the handler, so a bad one does not block the others.
type TrackerBatchEntriesRequest struct {
	Entries []TrackerHeartbeatRequest `json:"entries" validate:"required,min=1,max=5000"`
}

const trackerPageTitleMax = 500

// Clean fits what a browser reports into what can be stored: page titles have
// no length limit, and PostgreSQL text cannot hold NUL bytes.
func (r *TrackerHeartbeatRequest) Clean() {
	r.URL = strings.ReplaceAll(r.URL, "\x00", "")
	r.Domain = strings.ReplaceAll(r.Domain, "\x00", "")
	if r.PageTitle != nil {
		title := strings.ToValidUTF8(strings.ReplaceAll(*r.PageTitle, "\x00", ""), "")
		if runes := []rune(title); len(runes) > trackerPageTitleMax {
			title = string(runes[:trackerPageTitleMax])
		}
		r.PageTitle = &title
	}
}

type TrackerConsentRequest struct{}

type TrackerEndSessionRequest struct {
	Timestamp *time.Time `json:"timestamp,omitempty"`
}

type DomainCategoryRequest struct {
	DomainPattern string `json:"domain_pattern" validate:"required,max=255,excludesall=%_"`
	Category      string `json:"category" validate:"required,oneof=work communication social_media entertainment development design documentation other uncategorized"`
	IsProductive  bool   `json:"is_productive"`
}

type TrackerBulkClassifyDomainsRequest struct {
	Domains      []string `json:"domains" validate:"required,min=1,dive,required,max=255"`
	IsProductive bool     `json:"is_productive"`
	Category     *string  `json:"category,omitempty" validate:"omitempty,oneof=work communication social_media entertainment development design documentation other uncategorized"`
}
