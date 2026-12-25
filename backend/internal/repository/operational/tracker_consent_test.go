package operational

import (
	"context"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	repository "github.com/kana-consultant/kantor/backend/internal/repository"
)

// TestTrackerConsentAndReports runs against a migrated database
// (KANTOR_TEST_DATABASE_URL) inside one rolled-back transaction.
func TestTrackerConsentAndReports(t *testing.T) {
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
		INSERT INTO users (email, password_hash, full_name) VALUES ('consent@example.test', 'x', 'Consent') RETURNING id::text
	`).Scan(&userID); err != nil {
		t.Fatalf("create user: %v", err)
	}
	var db repository.DBTX = tx
	repo := NewTrackerRepository(db)

	consent := func(on bool, clock string, wantSince string) {
		t.Helper()
		got, err := repo.UpsertConsent(ctx, userID, on, "", at(clock))
		if err != nil {
			t.Fatal(err)
		}
		if got.Consented != on || got.ConsentedAt == nil || !got.ConsentedAt.Equal(at(wantSince)) {
			t.Errorf("consent %v at %s: consented %v since %v, want since %s", on, clock, got.Consented, got.ConsentedAt, wantSince)
		}
	}
	consent(true, "09:00:00", "09:00:00")
	consent(true, "11:00:00", "09:00:00") // a reconnect does not start over
	consent(false, "12:00:00", "09:00:00")
	consent(true, "13:00:00", "13:00:00") // turned off in between: a new consent

	// One hour on each of two days, on dates without other data.
	for _, day := range []string{"2001-03-01", "2001-03-02"} {
		if _, err := tx.Exec(ctx, `
			WITH session AS (
				INSERT INTO activity_sessions (user_id, date, timezone_offset_minutes, start_time, end_time, total_active_seconds, is_active)
				VALUES ($1::uuid, $2::date, 0, $2::date, $2::date + interval '1 hour', 3600, FALSE) RETURNING id
			)
			INSERT INTO activity_entries (session_id, user_id, url, domain, page_title, category, duration_seconds, started_at, ended_at)
			SELECT id, $1::uuid, 'https://unknown.test/', 'unknown.test', '', 'uncategorized', 3600, $2::date, $2::date + interval '1 hour' FROM session
		`, userID, day); err != nil {
			t.Fatal(err)
		}
	}
	day := func(value string) time.Time {
		parsed, err := time.Parse("2006-01-02", value)
		if err != nil {
			t.Fatal(err)
		}
		return parsed
	}
	for _, test := range []struct {
		from, to string
		seconds  int64
	}{{"2001-03-01", "2001-03-01", 3600}, {"2001-03-01", "2001-03-02", 7200}} {
		summary, err := repo.GetSummary(ctx, TrackerActivityRange{DateFrom: day(test.from), DateTo: day(test.to)})
		if err != nil {
			t.Fatal(err)
		}
		if summary.TotalUsers != 1 || len(summary.TopUnproductiveDomains) != 1 || summary.TopUnproductiveDomains[0].DurationSeconds != test.seconds || summary.TopUnproductiveDomains[0].IsRated {
			t.Errorf("summary %s to %s = %+v, want %d seconds on one site without a rule", test.from, test.to, summary, test.seconds)
		}
	}

	// A site that is given a category changes the reports about earlier days too.
	category := "design"
	if _, err := repo.BulkClassifyObservedDomains(ctx, []string{"unknown.test"}, true, &category); err != nil {
		t.Fatal(err)
	}
	both := TrackerActivityRange{DateFrom: day("2001-03-01"), DateTo: day("2001-03-02")}
	mine, err := repo.GetActivityOverview(ctx, userID, both)
	if err != nil {
		t.Fatal(err)
	}
	if len(mine.CategoryBreakdown) != 1 || mine.CategoryBreakdown[0].Category != "design" || mine.ProductivityScore != 100 || len(mine.TopDomains) != 1 || !mine.TopDomains[0].IsRated {
		t.Errorf("own activity after classifying = %+v, want everything under design", mine)
	}
	team, err := repo.GetTeamActivity(ctx, both, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(team.Users) != 1 || team.Users[0].CategoryBreakdown["design"] != 7200 {
		t.Errorf("team activity after classifying = %+v, want 7200 seconds under design", team.Users)
	}
}
