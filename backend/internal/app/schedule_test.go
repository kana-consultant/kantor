package app

import (
	"testing"
	"time"
)

func TestMinutesSince(t *testing.T) {
	t.Parallel()

	base := time.Date(2026, 7, 27, 8, 0, 0, 0, time.UTC)
	tests := []struct {
		name  string
		last  time.Time
		now   time.Time
		first time.Time
		count int
	}{
		{"first run", time.Time{}, base.Add(12 * time.Second), base, 1},
		{"next minute", base, base.Add(70 * time.Second), base.Add(time.Minute), 1},
		{"same minute", base, base.Add(50 * time.Second), time.Time{}, 0},
		{"a five minute run", base, base.Add(5*time.Minute + 3*time.Second), base.Add(time.Minute), 5},
		{"after a long sleep", base, base.Add(3 * time.Hour), base.Add(3 * time.Hour), 1},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			got := minutesSince(tt.last, tt.now)
			if len(got) != tt.count {
				t.Fatalf("minutesSince() = %v, want %d minutes", got, tt.count)
			}
			if tt.count > 0 && !got[0].Equal(tt.first) {
				t.Errorf("first minute = %v, want %v", got[0], tt.first)
			}
		})
	}
}

func TestSetSessionTimezone(t *testing.T) {
	t.Parallel()

	jakarta, err := time.LoadLocation("Asia/Jakarta")
	if err != nil {
		t.Fatal(err)
	}
	params := map[string]string{}
	setSessionTimezone(params, jakarta)
	if params["timezone"] != "Asia/Jakarta" {
		t.Errorf("timezone = %q, want Asia/Jakarta", params["timezone"])
	}

	params = map[string]string{"TimeZone": "UTC"}
	setSessionTimezone(params, jakarta)
	if len(params) != 1 || params["TimeZone"] != "UTC" {
		t.Errorf("params = %v, want the DATABASE_URL value kept", params)
	}
}
