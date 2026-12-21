// Injury load rules A1 (2026-12-05): wrong form raises the joint score. Sessions are built by the parametric simulator
// (scripts/lib/exerciseSim.mjs — the same one as the engine scenarios) and run through the REAL movementSession and
// buildSessionRecord, then scored by the injury tracker. The dataset has no knee-caving squats (README: its bad squats
// are mainly shallow), so this is the "recorded session" for knee caving.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildInjurySummary, sessionScores, repFaults, REJECTED_FAULT_SHARE } from '../src/utils/injuryTracker.js'
import { recordOf } from './helpers/simRecord.mjs'

const stand = { movement: 'stand', reps: 1, repMs: 2500 }
const twice = (rec) => buildInjurySummary([{ ...rec, id: 'a', started_at: '2026-12-05T09:00:00Z' }, { ...rec, id: 'b', started_at: '2026-12-05T10:00:00Z' }],
  { now: '2026-12-05T12:00:00Z', today: '2026-12-05' })
const RANK = { Low: 0, Medium: 1, High: 2 }

test('a session full of knee-caving squats (front view) raises the knee to at least Medium', () => {
  const rec = recordOf('squat', [stand, { exercise: 'squat', reps: 10, restMs: 500, fault: 'knee_valgus' }])
  const k = twice(rec).regions.knee
  assert.ok(RANK[k.level] >= RANK.Medium, `knee ${k.score} ${k.level}`)
  assert.equal(k.top_error.key, 'knee_valgus')
})

test('side-view squats with heels lifting count the knee (valgus is judged front-on only)', () => {
  const rec = recordOf('squat', [stand, { exercise: 'squat', reps: 10, restMs: 500, fault: 'heel_lift' }], { yaw: 90 })
  const k = twice(rec).regions.knee
  assert.ok(k.score > 0, `knee ${k.score}`)
  assert.equal(k.top_error.key, 'heel_lift')
})

test('push-ups rejected for elbow flare with no recorded error now raise the shoulder (inferred, 50 % of each rep)', () => {
  const rec = recordOf('pushup', [stand, { movement: 'get_down', reps: 1, repMs: 2000 }, { exercise: 'pushup', reps: 10, restMs: 500, fault: 'elbow_flare' }], { yaw: 90 })
  const rejected = rec.reps.filter((r) => r.rejected_reason === 'elbow_flare')
  assert.ok(rejected.length >= 8 && rejected.every((r) => r.errors.length === 0), 'the engine leaves no error on these reps')
  const f = repFaults(rec, rejected[0])
  assert.deepEqual(f.map((x) => [x.key, x.region, x.inferred]), [['elbow_flare', 'shoulder', true]])
  assert.equal(f[0].d, rejected[0].duration_ms * REJECTED_FAULT_SHARE)
  const s = twice(rec).regions.shoulder
  assert.ok(s.score > 0 && s.top_error.key === 'elbow_flare', `shoulder ${s.score}`)
})

test('a recorded fault is not counted twice; different-movement and form-only rejections add nothing', () => {
  const sess = { exercise_type: 'dumbbell_bicep_curl', camera_view: 'side' }
  assert.deepEqual(repFaults(sess, { valid: false, rejected_reason: 'arm_swing', duration_ms: 2000, errors: [{ key: 'elbow_drift_left', duration_ms: 300 }] })
    .map((x) => x.key), ['elbow_drift'])
  assert.deepEqual(repFaults(sess, { valid: false, rejected_reason: 'different_movement', duration_ms: 2000, errors: [{ key: 'body_swing', duration_ms: 900 }] }), [])
  assert.deepEqual(repFaults(sess, { valid: false, rejected_reason: 'partial_range', duration_ms: 2000, errors: [] }), [])
  assert.deepEqual(repFaults(sess, { valid: true, rejected_reason: null, duration_ms: 2000, errors: [] }), [])
  // a safety reason weighs as a safety check (body swing on a curl)
  const sc = sessionScores({ ...sess, active_seconds: 20, reps: [{ valid: false, rejected_reason: 'body_swing', duration_ms: 2000, errors: [] }] })
  assert.equal(sc.regions.spine.t_high_ms, 1000)
})
