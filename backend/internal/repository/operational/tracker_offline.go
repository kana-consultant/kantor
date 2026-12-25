package operational

import (
	"context"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	repository "github.com/kana-consultant/kantor/backend/internal/repository"
)

// trackerOfflineTimeout bounds one offline batch. A full queue is 5000 beats,
// written with a handful of statements, so this is a safety net only.
const trackerOfflineTimeout = 20 * time.Second

// TrackerOfflineBeat is one heartbeat the extension kept while it could not
// reach the server.
type TrackerOfflineBeat struct {
	URL                   string
	Domain                string
	PageTitle             *string
	IsIdle                bool
	Timestamp             time.Time
	TimezoneOffsetMinutes int
	TimezoneName          *string
}

// TrackerOfflineParams holds a batch of kept beats, in any order.
type TrackerOfflineParams struct {
	UserID string
	Beats  []TrackerOfflineBeat
	// NotBefore drops beats that are too old to count.
	NotBefore time.Time
	// ConsentedAt is when the consent that holds now was given.
	ConsentedAt time.Time
	Now         time.Time
}

type trackerInterval struct {
	start time.Time
	end   time.Time
}

// consentChange is one time a user turned the tracker on or off.
type consentChange struct {
	at time.Time
	on bool
}

type plannedEntry struct {
	url             string
	domain          string
	pageTitle       *string
	durationSeconds int
	startedAt       time.Time
	endedAt         time.Time
}

// plannedSession is a stretch of kept beats that no recorded session covers.
type plannedSession struct {
	offsetMinutes int
	startedAt     time.Time
	endedAt       time.Time
	activeSeconds int
	idleSeconds   int
	beats         int
	entries       []plannedEntry
	// afterRecorded is set when the stretch follows a recorded session without
	// a stale gap: its first beat is credited from the end of that session.
	afterRecorded bool
}

func (s *plannedSession) localDate() string {
	return trackerLocalDateString(s.startedAt, s.offsetMinutes)
}

// credit adds the time between the last seen moment and timestamp, capped like
// a live heartbeat.
func (s *plannedSession) credit(beat TrackerOfflineBeat, timestamp time.Time) {
	seconds := cappedHeartbeatDelta(s.endedAt, timestamp)
	s.endedAt = timestamp
	if beat.IsIdle {
		s.idleSeconds += seconds
		return
	}
	if seconds == 0 {
		return
	}
	s.activeSeconds += seconds
	if last := len(s.entries) - 1; last >= 0 && s.entries[last].url == beat.URL && s.entries[last].domain == beat.Domain {
		s.entries[last].durationSeconds += seconds
		s.entries[last].endedAt = timestamp
		s.entries[last].pageTitle = beat.PageTitle
		return
	}
	s.entries = append(s.entries, plannedEntry{
		url:             beat.URL,
		domain:          beat.Domain,
		pageTitle:       beat.PageTitle,
		durationSeconds: seconds,
		startedAt:       timestamp.Add(-time.Duration(seconds) * time.Second),
		endedAt:         timestamp,
	})
}

// consentGaps returns the time in which the tracker was turned off. People turn
// it off and on during the day, so the current consent alone does not tell what
// may be stored: a beat from this morning is fine when the tracker was on then.
// Time before the first known change counts as off.
func consentGaps(changes []consentChange, consentedAt time.Time) []trackerInterval {
	var gaps []trackerInterval
	var offSince time.Time
	on := false
	for _, change := range changes {
		if change.on && !on {
			gaps = append(gaps, trackerInterval{start: offSince, end: change.at})
		}
		if !change.on && on {
			offSince = change.at
		}
		on = change.on
	}
	if !on {
		gaps = append(gaps, trackerInterval{start: offSince, end: consentedAt})
	}
	return gaps
}

// planOfflineSessions turns kept beats into sessions. It follows the rules of
// live heartbeats (a beat credits at most trackerMaxHeartbeatGapSeconds, a gap
// over trackerStaleSessionGapSeconds starts a new session, a session holds one
// local day) and never credits time a recorded session already covers, so
// sending the same batch twice changes nothing.
//
// beats and recorded are sorted by time; offsets holds the time zone offset of
// each beat. recorded also holds the time without consent.
func planOfflineSessions(beats []TrackerOfflineBeat, offsets []int, recorded []trackerInterval) []plannedSession {
	const staleGap = trackerStaleSessionGapSeconds * time.Second

	var sessions []plannedSession
	var current *plannedSession
	next := 0 // first recorded session that starts after the beat
	var recordedUntil time.Time

	for index, beat := range beats {
		timestamp := beat.Timestamp
		for next < len(recorded) && !recorded[next].start.After(timestamp) {
			if recorded[next].end.After(recordedUntil) {
				recordedUntil = recorded[next].end
			}
			// A recorded session lies between the previous beat and this one.
			current = nil
			next++
		}
		if !recordedUntil.IsZero() && !timestamp.After(recordedUntil) {
			current = nil
			continue
		}

		if current != nil && timestamp.Sub(current.endedAt) > staleGap {
			current = nil
		}
		if current != nil && trackerLocalDateString(timestamp, current.offsetMinutes) != current.localDate() {
			// Past midnight: end the session there and go on in a new one.
			offset := current.offsetMinutes
			midnight := trackerLocalDateOnly(timestamp, offset).Add(time.Duration(offset) * time.Minute)
			current.credit(beat, midnight)
			sessions = append(sessions, plannedSession{offsetMinutes: offset, startedAt: midnight, endedAt: midnight})
			current = &sessions[len(sessions)-1]
		}
		if current == nil {
			session := plannedSession{offsetMinutes: offsets[index], startedAt: timestamp, endedAt: timestamp}
			if !recordedUntil.IsZero() && timestamp.Sub(recordedUntil) <= staleGap {
				session.afterRecorded = true
				session.startedAt = recordedUntil
				session.endedAt = recordedUntil
				if midnight := trackerLocalDateOnly(timestamp, session.offsetMinutes).Add(time.Duration(session.offsetMinutes) * time.Minute); midnight.After(recordedUntil) {
					// The recorded session belongs to the day before.
					session.afterRecorded = false
					session.startedAt = midnight
					session.endedAt = midnight
				}
			}
			sessions = append(sessions, session)
			current = &sessions[len(sessions)-1]
		}
		current.credit(beat, timestamp)
		current.beats++
	}
	return sessions
}

// RecordOfflineBeats stores beats the extension kept while it could not reach
// the server and returns how many of them added to the user's activity. Beats
// in time that is already recorded, from while the tracker was turned off or
// from the future are left out.
//
// It works on the user's own recorded sessions, not on the session id the
// extension sends: that session is closed once the user has been offline for
// longer than the stale gap.
func (r *TrackerRepository) RecordOfflineBeats(ctx context.Context, params TrackerOfflineParams) (int, error) {
	ctx, cancel := context.WithTimeout(ctx, trackerOfflineTimeout)
	defer cancel()

	now := params.Now.UTC()
	beats := make([]TrackerOfflineBeat, 0, len(params.Beats))
	for _, beat := range params.Beats {
		beat.Timestamp = beat.Timestamp.UTC()
		if beat.Timestamp.After(now) || beat.Timestamp.Before(params.NotBefore) {
			continue
		}
		beats = append(beats, beat)
	}
	if len(beats) == 0 {
		return 0, nil
	}
	sort.SliceStable(beats, func(i, j int) bool { return beats[i].Timestamp.Before(beats[j].Timestamp) })

	tx, err := repository.DB(ctx, r.db).Begin(ctx)
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	// Same lock as StartSession and RecordHeartbeat.
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, params.UserID); err != nil {
		return 0, err
	}

	offsets, err := r.offlineBeatOffsets(ctx, tx, params.UserID, beats)
	if err != nil {
		return 0, err
	}
	recorded, active, err := listRecordedIntervals(ctx, tx, params.UserID, beats[0].Timestamp.Add(-trackerStaleSessionGapSeconds*time.Second))
	if err != nil {
		return 0, err
	}
	changes, err := listConsentChanges(ctx, tx, params.UserID, beats[0].Timestamp)
	if err != nil {
		return 0, err
	}
	covered := append(recorded, consentGaps(changes, params.ConsentedAt.UTC())...)
	sort.Slice(covered, func(i, j int) bool { return covered[i].start.Before(covered[j].start) })
	planned := planOfflineSessions(beats, offsets, covered)

	used := 0
	categories := map[string]string{}
	for index := range planned {
		session := &planned[index]
		if session.activeSeconds+session.idleSeconds == 0 {
			continue // a lone beat proves no time
		}
		used += session.beats

		var sessionID string
		if active != nil && session.afterRecorded && session.startedAt.Equal(active.lastSeen) &&
			trackerLocalDateString(session.endedAt, active.offsetMinutes) == active.date {
			// Still the same sitting: the open session just goes on.
			sessionID = active.id
			active.lastSeen = session.endedAt
			if _, err := tx.Exec(ctx, `
				UPDATE activity_sessions
				SET total_active_seconds = total_active_seconds + $2,
					total_idle_seconds = total_idle_seconds + $3,
					end_time = $4,
					updated_at = $4
				WHERE id = $1::uuid
			`, sessionID, session.activeSeconds, session.idleSeconds, session.endedAt); err != nil {
				return 0, err
			}
		} else {
			if active != nil && !session.startedAt.Before(active.lastSeen) {
				// The open session was left behind; only one may be open.
				if _, err := r.closeSessionAt(ctx, tx, active.id, params.UserID, active.lastSeen); err != nil {
					return 0, err
				}
				active = nil
			}
			if err := tx.QueryRow(ctx, `
				INSERT INTO activity_sessions (user_id, date, timezone_offset_minutes, start_time, end_time, updated_at, total_active_seconds, total_idle_seconds, is_active)
				VALUES ($1::uuid, $2::date, $3, $4, $5, $5, $6, $7, FALSE)
				RETURNING id::text
			`, params.UserID, session.localDate(), session.offsetMinutes, session.startedAt, session.endedAt, session.activeSeconds, session.idleSeconds).Scan(&sessionID); err != nil {
				return 0, err
			}
		}
		if err := r.insertOfflineEntries(ctx, tx, params.UserID, sessionID, session.entries, categories); err != nil {
			return 0, err
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}
	return used, nil
}

func (r *TrackerRepository) insertOfflineEntries(ctx context.Context, tx pgx.Tx, userID string, sessionID string, entries []plannedEntry, categories map[string]string) error {
	if len(entries) == 0 {
		return nil
	}
	urls := make([]string, len(entries))
	domains := make([]string, len(entries))
	titles := make([]string, len(entries))
	names := make([]string, len(entries))
	durations := make([]int32, len(entries))
	starts := make([]time.Time, len(entries))
	ends := make([]time.Time, len(entries))
	for index, entry := range entries {
		category, known := categories[entry.domain]
		if !known {
			var err error
			if category, _, err = r.resolveDomainCategory(ctx, tx, entry.domain); err != nil {
				return err
			}
			categories[entry.domain] = category
		}
		urls[index] = entry.url
		domains[index] = entry.domain
		titles[index] = strings.TrimSpace(derefString(entry.pageTitle))
		names[index] = category
		durations[index] = int32(entry.durationSeconds)
		starts[index] = entry.startedAt
		ends[index] = entry.endedAt
	}
	_, err := tx.Exec(ctx, `
		INSERT INTO activity_entries (session_id, user_id, url, domain, page_title, category, duration_seconds, started_at, ended_at)
		SELECT $1::uuid, $2::uuid, e.url, e.domain, NULLIF(e.page_title, ''), e.category, e.duration_seconds, e.started_at, e.ended_at
		FROM unnest($3::text[], $4::text[], $5::text[], $6::text[], $7::int[], $8::timestamptz[], $9::timestamptz[])
			AS e (url, domain, page_title, category, duration_seconds, started_at, ended_at)
	`, sessionID, userID, urls, domains, titles, names, durations, starts, ends)
	return err
}

type activeTrackerSession struct {
	id            string
	date          string
	offsetMinutes int
	lastSeen      time.Time
}

// listRecordedIntervals returns the user's sessions that end after since, by
// start time, and the open one.
func listRecordedIntervals(ctx context.Context, tx pgx.Tx, userID string, since time.Time) ([]trackerInterval, *activeTrackerSession, error) {
	rows, err := tx.Query(ctx, `
		SELECT id::text, to_char(date, 'YYYY-MM-DD'), timezone_offset_minutes, start_time, GREATEST(start_time, updated_at), is_active
		FROM activity_sessions
		WHERE user_id = $1::uuid AND (is_active OR GREATEST(start_time, updated_at) >= $2)
		ORDER BY start_time
	`, userID, since)
	if err != nil {
		return nil, nil, err
	}
	defer rows.Close()

	var recorded []trackerInterval
	var active *activeTrackerSession
	for rows.Next() {
		var session activeTrackerSession
		var interval trackerInterval
		var isActive bool
		if err := rows.Scan(&session.id, &session.date, &session.offsetMinutes, &interval.start, &interval.end, &isActive); err != nil {
			return nil, nil, err
		}
		interval.start, interval.end = interval.start.UTC(), interval.end.UTC()
		recorded = append(recorded, interval)
		if isActive {
			session.lastSeen = interval.end
			active = &session
		}
	}
	return recorded, active, rows.Err()
}

// offlineBeatOffsets resolves each beat's time zone offset like a live
// heartbeat does: its own zone, then the zone or offset stored for the user,
// then the offset it was sent with.
func (r *TrackerRepository) offlineBeatOffsets(ctx context.Context, tx pgx.Tx, userID string, beats []TrackerOfflineBeat) ([]int, error) {
	userContext, err := r.getUserTrackerContext(ctx, tx, userID)
	if err != nil {
		return nil, err
	}
	offsets := make([]int, len(beats))
	for index, beat := range beats {
		offsets[index] = resolveTrackerOffset(userContext, beat.Timestamp, normalizeTrackerTimezoneName(beat.TimezoneName), beat.TimezoneOffsetMinutes)
	}
	return offsets, nil
}

func resolveTrackerOffset(userContext trackerUserContext, timestamp time.Time, timezoneName *string, requestOffset int) int {
	for _, name := range []*string{timezoneName, userContext.BrowserTimezone} {
		if name == nil {
			continue
		}
		if offset, ok := trackerOffsetFromTimezone(timestamp, *name); ok {
			return offset
		}
	}
	if userContext.BrowserTimezoneOffsetMinutes != nil {
		return normalizeTrackerTimezoneOffset(*userContext.BrowserTimezoneOffsetMinutes)
	}
	return normalizeTrackerTimezoneOffset(requestOffset)
}

// listConsentChanges returns when the user turned the tracker on or off since
// from, with the last change before it. activity_consents only keeps the last
// one of each; the audit log has them all.
func listConsentChanges(ctx context.Context, tx pgx.Tx, userID string, from time.Time) ([]consentChange, error) {
	rows, err := tx.Query(ctx, `
		WITH changes AS (
			SELECT created_at, (new_value->>'consented')::boolean AS consented
			FROM audit_logs
			WHERE user_id = $1::uuid
			  AND module = 'operational'
			  AND resource = 'tracker_consent'
			  AND new_value->>'consented' IN ('true', 'false')
		)
		SELECT created_at, consented
		FROM changes
		WHERE created_at >= COALESCE((SELECT MAX(created_at) FROM changes WHERE created_at < $2), $2)
		ORDER BY created_at
	`, userID, from)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var changes []consentChange
	for rows.Next() {
		var change consentChange
		if err := rows.Scan(&change.at, &change.on); err != nil {
			return nil, err
		}
		change.at = change.at.UTC()
		changes = append(changes, change)
	}
	return changes, rows.Err()
}
