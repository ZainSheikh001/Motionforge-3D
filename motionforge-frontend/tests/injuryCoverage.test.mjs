// Injury load rules Part A (2026-12-05): A2 a session only affects the regions it covers, A5 level = worse of form risk
// and pain. Mirrors motionforge-backend/tests/test_injury_load_rules.py.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildInjurySummary, repFaults, sessionScores, effectiveActiveMs } from '../src/utils/injuryTracker.js'
import { recordOf } from './helpers/simRecord.mjs'

const NOW = '2026-12-05T12:00:00Z'
const rep = (errors = [], o = {}) => ({ valid: true, rejected_reason: null, accuracy_score: 90, duration_ms: 2000, errors, ...o })
const at = (h) => new Date(Date.parse(NOW) - h * 3600000).toISOString()
// 2 × 1240 ms of knee valgus (not in a row → no streak flag) in 60 s: 100·2480/60000 + 50·2480/60000 = 6.2
const v = { key: 'knee_valgus', duration_ms: 1240 }
const kneeSquat = (i, h) => ({ id: `sq${i}`, started_at: at(h), active_seconds: 60, exercise_type: 'squat', camera_view: 'front', reps: [rep([v]), rep(), rep([v]), rep()] })
const curl = (i, h, o = {}) => ({ id: `c${i}`, started_at: at(h), active_seconds: 60, exercise_type: 'dumbbell_bicep_curl', camera_view: 'side', reps: Array.from({ length: 8 }, () => rep()), ...o })
const summary = (sessions, checkins = []) => buildInjurySummary(sessions, { now: NOW, today: '2026-12-05', checkins })

test('A2: the knee score stays 6.2 after a curl-only session (no dilution)', () => {
  const before = summary([kneeSquat(1, 5), kneeSquat(2, 4)]).regions.knee
  const after = summary([kneeSquat(1, 5), kneeSquat(2, 4), curl(1, 1)]).regions.knee
  assert.equal(before.score, 6.2)
  assert.equal(after.score, 6.2)
  assert.deepEqual(after.trend, before.trend)
  assert.equal(after.not_checked, null)
})

test('A2: a region no session covers has no score', () => {
  const s = summary([kneeSquat(1, 5), kneeSquat(2, 4)])
  assert.equal(s.regions.shoulder.score, null)
  assert.equal(s.regions.shoulder.level, null)
})

test('A5 (simple Joint Health 2026-12-09): form 6.2 (Low) + an old pain 4 check-in → still Low, from the score', () => {
  const k = summary([kneeSquat(1, 5), kneeSquat(2, 4)], [{ region: 'knee', score: 4, local_date: '2026-12-05' }]).regions.knee
  assert.equal(k.tracker_level, 'Low')
  assert.equal(k.level, 'Low')
  assert.equal(k.level_source, 'tracker')
})

// A4 (2026-12-05): another exercise inside a session, through the REAL engine (simulator → movementSession → record)

test('A4: knee-caving squats inside a curl session: knee unchanged, no curl form errors, episode kept', () => {
  const curls = (n) => ({ exercise: 'dumbbell_bicep_curl', reps: n, restMs: 500 })
  const rec = recordOf('dumbbell_bicep_curl', [{ movement: 'stand', reps: 1, repMs: 2500 }, curls(6), { movement: 'stand', reps: 1, repMs: 1000 },
    { exercise: 'squat', reps: 8, restMs: 500, fault: 'knee_valgus' }, { movement: 'stand', reps: 1, repMs: 1000 }, curls(6)])
  const ep = rec.mismatch_episodes
  assert.ok(ep.length >= 1 && ep.some((e) => e.detected_as === 'squat'), 'the summary still shows "Different movement detected"')
  assert.equal(rec.reps.filter((r) => r.valid).length, 12)                       // only the curls count
  for (const r of rec.reps.filter((x) => x.rejected_reason === 'different_movement')) assert.deepEqual(repFaults(rec, r), [])
  const sc = sessionScores(rec)
  assert.equal(sc.regions.knee.score, 0)
  assert.equal(sc.regions.spine.score, 0)
  assert.equal(effectiveActiveMs(rec), rec.active_seconds * 1000 - ep.reduce((a, e) => a + e.duration_ms, 0))
  const at2 = { ...rec, id: 'mix', started_at: at(1) }
  assert.equal(summary([kneeSquat(1, 5), kneeSquat(2, 4), at2]).regions.knee.score, 6.2)
})

test('A4: the episode time is left out of the active time (the shared fixture case checks the scores)', () => {
  const s = { active_seconds: 47, mismatch_episodes: [{ detected_as: 'squat', duration_ms: 18000 }] }
  assert.equal(effectiveActiveMs(s), 29000)
  assert.equal(effectiveActiveMs({ active_seconds: 10, mismatch_episodes: [{ duration_ms: 25000 }] }), 0)
  assert.equal(effectiveActiveMs({ active_seconds: 30 }), 30000)
})
