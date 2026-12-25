package operational

import (
	"context"
	"fmt"
	"os"
	"reflect"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	repository "github.com/kana-consultant/kantor/backend/internal/repository"
)

// jakarta is UTC+7 as a browser reports it.
const jakarta = -420

func at(clock string) time.Time {
	value, err := time.ParseInLocation("2006-01-02 15:04:05", "2026-12-22 "+clock, time.FixedZone("WIB", 7*3600))
	if err != nil {
		panic(err)
	}
	return value.UTC()
}

// beatsEvery returns count beats, 30 seconds apart like the extension sends them.
func beatsEvery30s(from time.Time, count int, domain string) []TrackerOfflineBeat {
	beats := make([]TrackerOfflineBeat, count)
	for index := range beats {
		beats[index] = TrackerOfflineBeat{
			URL:                   "https://" + domain + "/",
			Domain:                domain,
			Timestamp:             from.Add(time.Duration(index) * 30 * time.Second),
			TimezoneOffsetMinutes: jakarta,
		}
	}
	return beats
}

func plan(beats []TrackerOfflineBeat, recorded ...trackerInterval) []plannedSession {
	offsets := make([]int, len(beats))
	for index := range offsets {
		offsets[index] = jakarta
	}
	return planOfflineSessions(beats, offsets, recorded)
}

func describe(sessions []plannedSession) string {
	wib := time.FixedZone("WIB", 7*3600)
	out := ""
	for _, session := range sessions {
		out += fmt.Sprintf("[%s-%s active=%d idle=%d entries=%d follows=%v]",
			session.startedAt.In(wib).Format("02 15:04:05"), session.endedAt.In(wib).Format("02 15:04:05"),
			session.activeSeconds, session.idleSeconds, len(session.entries), session.afterRecorded)
	}
	return out
}

func TestPlanOfflineSessions(t *testing.T) {
	morning := trackerInterval{start: at("09:00:00"), end: at("10:00:00")}
	idle := beatsEvery30s(at("13:00:00"), 3, "a.test")
	idle[1].IsIdle = true

	twoSites := append(beatsEvery30s(at("13:00:00"), 3, "a.test"), beatsEvery30s(at("13:01:30"), 2, "b.test")...)

	for _, test := range []struct {
		name     string
		beats    []TrackerOfflineBeat
		recorded []trackerInterval
		want     string
	}{
		{"a stretch of its own", beatsEvery30s(at("13:00:00"), 121, "a.test"), nil,
			"[22 13:00:00-22 14:00:00 active=3600 idle=0 entries=1 follows=false]"},
		{"goes on from a recorded session", beatsEvery30s(at("10:00:30"), 120, "a.test"), []trackerInterval{morning},
			"[22 10:00:00-22 11:00:00 active=3600 idle=0 entries=1 follows=true]"},
		{"time already recorded is not counted twice", beatsEvery30s(at("09:00:00"), 121, "a.test"), []trackerInterval{morning}, ""},
		{"only the part outside a recorded session counts", beatsEvery30s(at("09:30:00"), 121, "a.test"), []trackerInterval{morning},
			"[22 10:00:00-22 10:30:00 active=1800 idle=0 entries=1 follows=true]"},
		{"a recorded session in the middle splits the stretch", beatsEvery30s(at("08:30:00"), 241, "a.test"), []trackerInterval{morning},
			"[22 08:30:00-22 08:59:30 active=1770 idle=0 entries=1 follows=false][22 10:00:00-22 10:30:00 active=1800 idle=0 entries=1 follows=true]"},
		{"a long gap starts a new session without filling the gap", append(beatsEvery30s(at("13:00:00"), 3, "a.test"), beatsEvery30s(at("15:00:00"), 3, "a.test")...), nil,
			"[22 13:00:00-22 13:01:00 active=60 idle=0 entries=1 follows=false][22 15:00:00-22 15:01:00 active=60 idle=0 entries=1 follows=false]"},
		{"a short gap credits at most two minutes", append(beatsEvery30s(at("13:00:00"), 1, "a.test"), beatsEvery30s(at("13:10:00"), 1, "a.test")...), nil,
			"[22 13:00:00-22 13:10:00 active=120 idle=0 entries=1 follows=false]"},
		{"idle time is kept apart", idle, nil,
			"[22 13:00:00-22 13:01:00 active=30 idle=30 entries=1 follows=false]"},
		{"every site gets its own entry", twoSites, nil,
			"[22 13:00:00-22 13:02:00 active=120 idle=0 entries=2 follows=false]"},
		{"midnight splits the day", beatsEvery30s(at("23:59:15"), 4, "a.test"), nil,
			"[22 23:59:15-23 00:00:00 active=45 idle=0 entries=1 follows=false][23 00:00:00-23 00:00:45 active=45 idle=0 entries=1 follows=false]"},
	} {
		t.Run(test.name, func(t *testing.T) {
			if got := describe(plan(test.beats, test.recorded...)); got != test.want {
				t.Errorf("got  %s\nwant %s", got, test.want)
			}
		})
	}
}

// TestRecordOfflineBeats runs against a migrated database
// (KANTOR_TEST_DATABASE_URL) inside one rolled-back transaction.
func TestRecordOfflineBeats(t *testing.T) {
	dsn := os.Getenv("KANTOR_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("KANTOR_TEST_DATABASE_URL not set")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer pool.Close()
	conn, err := pool.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Release()
	if _, err := conn.Exec(ctx, `SELECT set_config('app.current_tenant', (SELECT id::text FROM tenants ORDER BY created_at LIMIT 1), false)`); err != nil {
		t.Fatal(err)
	}
	defer func() { _, _ = conn.Exec(context.Background(), "RESET ALL") }()
	tx, err := conn.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()

	var userID string
	if err := tx.QueryRow(ctx, `
		INSERT INTO users (email, password_hash, full_name) VALUES ('offline-beats@example.test', 'x', 'Offline Beats') RETURNING id::text
	`).Scan(&userID); err != nil {
		t.Fatalf("create user: %v", err)
	}
	var db repository.DBTX = tx
	repo := NewTrackerRepository(db)

	// totals returns sessions, open sessions, active seconds and entry seconds.
	totals := func() [4]int {
		t.Helper()
		var got [4]int
		if err := tx.QueryRow(ctx, `
			SELECT COUNT(*), COUNT(*) FILTER (WHERE is_active), COALESCE(SUM(total_active_seconds), 0),
				(SELECT COALESCE(SUM(duration_seconds), 0) FROM activity_entries WHERE user_id = $1::uuid)
			FROM activity_sessions WHERE user_id = $1::uuid
		`, userID).Scan(&got[0], &got[1], &got[2], &got[3]); err != nil {
			t.Fatal(err)
		}
		return got
	}
	check := func(step string, want [4]int) {
		t.Helper()
		if got := totals(); got != want {
			t.Fatalf("%s: sessions, open, active, entries = %v, want %v", step, got, want)
		}
	}
	consentedAt := at("08:00:00")
	record := func(now time.Time, beats []TrackerOfflineBeat) int {
		t.Helper()
		used, err := repo.RecordOfflineBeats(ctx, TrackerOfflineParams{UserID: userID, Beats: beats, NotBefore: at("00:00:00"), ConsentedAt: consentedAt, Now: now})
		if err != nil {
			t.Fatalf("record: %v", err)
		}
		return used
	}

	// Online from 09:00 to 09:01, then offline.
	var openID string
	if err := tx.QueryRow(ctx, `
		INSERT INTO activity_sessions (user_id, date, timezone_offset_minutes, start_time, end_time, updated_at, total_active_seconds)
		VALUES ($1::uuid, '2026-12-22', $2, $3, $4, $4, 60) RETURNING id::text
	`, userID, jakarta, at("09:00:00"), at("09:01:00")).Scan(&openID); err != nil {
		t.Fatal(err)
	}

	// Back within a few minutes: the open session goes on.
	short := beatsEvery30s(at("09:01:30"), 8, "a.test")
	if used := record(at("09:05:10"), short); used != 8 {
		t.Errorf("short stretch used %d beats, want 8", used)
	}
	check("short stretch", [4]int{1, 1, 300, 240})
	// The next live heartbeat still finds that session and adds 30 seconds.
	if _, session, err := repo.RecordHeartbeat(ctx, TrackerHeartbeatParams{
		SessionID: openID, UserID: userID, URL: "https://a.test/", Domain: "a.test", Timestamp: at("09:05:30"), Now: at("09:05:30"), TimezoneOffsetMinutes: jakarta,
	}); err != nil || session.ID != openID {
		t.Fatalf("live heartbeat after a short stretch: session %q, err %v", session.ID, err)
	}
	check("live heartbeat", [4]int{1, 1, 330, 270})

	// Five hours offline, more than 500 beats, some twice and out of order. The
	// server closed the session in the meantime.
	if _, err := repo.EndStaleSessions(ctx, at("09:30:00")); err != nil {
		t.Fatal(err)
	}
	long := beatsEvery30s(at("09:06:00"), 600, "b.test")
	shuffled := append(append([]TrackerOfflineBeat{}, long[300:]...), long[:400]...)
	record(at("14:06:00"), shuffled)
	check("long stretch", [4]int{2, 0, 330 + 18000, 270 + 18000})
	if used := record(at("14:07:00"), shuffled); used != 0 {
		t.Errorf("sending the same batch again used %d beats", used)
	}
	check("same batch again", [4]int{2, 0, 18330, 18270})

	// Beats that must not count: before the consent and in the future.
	record(at("14:30:00"), append(beatsEvery30s(at("07:00:00"), 10, "a.test"), beatsEvery30s(at("15:00:00"), 10, "a.test")...))
	check("outside the allowed time", [4]int{2, 0, 18330, 18270})

	// An open session that was left behind is closed, never left as a second one.
	if _, err := tx.Exec(ctx, `
		INSERT INTO activity_sessions (user_id, date, timezone_offset_minutes, start_time, end_time, updated_at)
		VALUES ($1::uuid, '2026-12-22', $2, $3, $3, $3)
	`, userID, jakarta, at("16:00:00")); err != nil {
		t.Fatal(err)
	}
	record(at("18:00:00"), beatsEvery30s(at("17:00:00"), 3, "a.test"))
	check("session left behind", [4]int{4, 0, 18390, 18330})

	// Turned off at 19:00 and on again at 20:00: what was kept before 19:00 still
	// counts, what was kept in between does not.
	for _, change := range []struct {
		clock string
		on    bool
	}{{"08:00:00", true}, {"19:00:00", false}, {"20:00:00", true}} {
		if _, err := tx.Exec(ctx, `
			INSERT INTO audit_logs (user_id, action, module, resource, resource_id, new_value, created_at)
			VALUES ($1::uuid, 'update', 'operational', 'tracker_consent', $1::text, jsonb_build_object('consented', $2::boolean), $3)
		`, userID, change.on, at(change.clock)); err != nil {
			t.Fatal(err)
		}
	}
	consentedAt = at("20:00:00")
	record(at("21:00:00"), append(beatsEvery30s(at("18:55:00"), 20, "a.test"), beatsEvery30s(at("19:58:00"), 10, "a.test")...))
	check("turned off for an hour", [4]int{6, 0, 18390 + 270 + 150, 18330 + 270 + 150})
}

func TestConsentGaps(t *testing.T) {
	var start time.Time
	tests := []struct {
		name        string
		changes     []consentChange
		consentedAt string
		want        []trackerInterval
	}{
		{"nothing known but the current consent", nil, "09:00:00", []trackerInterval{{start, at("09:00:00")}}},
		{"on since before", []consentChange{{at("08:00:00"), true}}, "08:00:00", []trackerInterval{{start, at("08:00:00")}}},
		{"turned on again while on", []consentChange{{at("08:00:00"), true}, {at("10:00:00"), true}}, "10:00:00", []trackerInterval{{start, at("08:00:00")}}},
		{
			"off during lunch",
			[]consentChange{{at("08:00:00"), true}, {at("12:00:00"), false}, {at("13:00:00"), true}},
			"13:00:00",
			[]trackerInterval{{start, at("08:00:00")}, {at("12:00:00"), at("13:00:00")}},
		},
		{"the last change is missing", []consentChange{{at("08:00:00"), true}, {at("12:00:00"), false}}, "13:00:00", []trackerInterval{{start, at("08:00:00")}, {at("12:00:00"), at("13:00:00")}}},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := consentGaps(test.changes, at(test.consentedAt)); !reflect.DeepEqual(got, test.want) {
				t.Errorf("gaps = %v, want %v", got, test.want)
			}
		})
	}
}
