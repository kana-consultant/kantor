package middleware

import (
	"math"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/kana-consultant/kantor/backend/internal/response"
)

type ipRateLimiter struct {
	maxRequests int
	window      time.Duration

	mu      sync.Mutex
	entries map[string]rateLimitEntry
}

type rateLimitEntry struct {
	count   int
	resetAt time.Time
}

func NewIPRateLimit(maxRequests int, window time.Duration, code string, message string) func(http.Handler) http.Handler {
	return newRateLimit(maxRequests, window, errorResponder(code, message), func(r *http.Request) string {
		return clientIPFromRequest(r)
	})
}

// NewKeyedRateLimit throttles by a caller-supplied key and lets the caller
// write the 429 body, for public endpoints whose clients expect their own
// response shape. Retry-After is set before onLimited runs.
func NewKeyedRateLimit(
	maxRequests int,
	window time.Duration,
	keyFn func(*http.Request) string,
	onLimited func(w http.ResponseWriter, retryAfterSeconds int),
) func(http.Handler) http.Handler {
	return newRateLimit(maxRequests, window, onLimited, keyFn)
}

// NewUserRateLimit returns a middleware that throttles authenticated traffic
// by the authenticated user ID. When no principal is in the context (e.g. on
// public routes accidentally wrapped with this middleware) it falls back to
// the request IP so that anonymous traffic is still bounded.
func NewUserRateLimit(maxRequests int, window time.Duration, code string, message string) func(http.Handler) http.Handler {
	return newRateLimit(maxRequests, window, errorResponder(code, message), func(r *http.Request) string {
		if principal, ok := PrincipalFromContext(r.Context()); ok && principal.UserID != "" {
			return "user:" + principal.UserID
		}
		return "ip:" + clientIPFromRequest(r)
	})
}

func errorResponder(code string, message string) func(http.ResponseWriter, int) {
	return func(w http.ResponseWriter, retryAfterSeconds int) {
		response.WriteError(w, http.StatusTooManyRequests, code, message, map[string]int{
			"retry_after_seconds": retryAfterSeconds,
		})
	}
}

func newRateLimit(maxRequests int, window time.Duration, onLimited func(http.ResponseWriter, int), keyFn func(*http.Request) string) func(http.Handler) http.Handler {
	limiter := &ipRateLimiter{
		maxRequests: maxRequests,
		window:      window,
		entries:     make(map[string]rateLimitEntry),
	}

	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			retryAfter := limiter.retryAfter(keyFn(r), time.Now().UTC())
			if retryAfter > 0 {
				retryAfterSeconds := int(math.Ceil(retryAfter.Seconds()))
				if retryAfterSeconds < 1 {
					retryAfterSeconds = 1
				}

				w.Header().Set("Retry-After", strconv.Itoa(retryAfterSeconds))
				onLimited(w, retryAfterSeconds)
				return
			}

			next.ServeHTTP(w, r)
		})
	}
}

func (l *ipRateLimiter) retryAfter(key string, now time.Time) time.Duration {
	if key == "" {
		key = "unknown"
	}

	l.mu.Lock()
	defer l.mu.Unlock()

	if len(l.entries) > 1024 {
		for candidate, entry := range l.entries {
			if now.After(entry.resetAt) {
				delete(l.entries, candidate)
			}
		}
		// Hard cap: if most entries are still live, nuke everything
		// to prevent OOM under distributed attack
		if len(l.entries) > 10000 {
			clear(l.entries)
		}
	}

	entry, exists := l.entries[key]
	if !exists || now.After(entry.resetAt) {
		l.entries[key] = rateLimitEntry{
			count:   1,
			resetAt: now.Add(l.window),
		}
		return 0
	}

	if entry.count >= l.maxRequests {
		return entry.resetAt.Sub(now)
	}

	entry.count++
	l.entries[key] = entry
	return 0
}

// clientIPFromRequest resolves client IP from the trusted-proxy aware
// middleware context and falls back to the direct RemoteAddr when needed.
func clientIPFromRequest(r *http.Request) string {
	return ClientIPFromRequest(r)
}
