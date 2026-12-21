// E2E findings 2 + 3 (2026-12-06): short reached sets count in the body check; the shoulder press's cue-only checks
// (shrug, hips / knees moving) never raise joint risk. Mirrored in the backend (parity checked here).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { eligible, sessionJoints, buildInjurySummary } from '../src/utils/injuryTracker.js'
import { INJURY, INJURY_IGNORED_CHECKS } from '../src/utils/constants.js'

const rep = (keys, ms = 2000, extra = {}) => ({ valid: true, rejected_reason: null, duration_ms: ms, errors: keys.map((k) => ({ key: k, duration_ms: ms * 0.6 })), ...extra })
const sess = (o) => ({ id: o.id ?? 's1', exercise_type: 'squat', camera_view: 'front', started_at: '2026-12-06T10:00:00Z', mismatch_episodes: [], ...o })

test('a set that reached its target (≥ 5 valid reps) counts even under 20 s; other short sessions still don\'t', () => {
  const reps5 = [1, 2, 3, 4, 5].map(() => rep([]))
  assert.equal(eligible(sess({ active_seconds: 8, target_reached: true, reps_valid: 5, reps: reps5 })), true)
  assert.equal(eligible(sess({ active_seconds: 8, target_reached: false, reps_valid: 5, reps: reps5 })), false)
  assert.equal(eligible(sess({ active_seconds: 8, target_reached: true, reps_valid: 4, reps: reps5.slice(0, 4) })), false)
  assert.equal(eligible(sess({ active_seconds: 25, reps: reps5 })), true)
  assert.equal(eligible(sess({ active_seconds: 30, exercise_type: 'posture_analysis' })), false)
  // the E2E case: two short squat sets → the knee is covered (was "none of your workouts used it")
  const s = buildInjurySummary([
    sess({ id: 'a', active_seconds: 8, target_reached: true, reps_valid: 5, reps: reps5 }),
    sess({ id: 'b', active_seconds: 16, target_reached: true, reps_valid: 8, reps: [...reps5, ...reps5.slice(0, 3)], started_at: '2026-12-06T10:10:00Z' }),
  ], { now: '2026-12-06T12:00:00Z', today: '2026-12-06' })
  assert.equal(s.sessions_used, 2)
  assert.equal(s.regions.knee.covered, true)
  assert.equal(s.regions.knee.score, 0)
})

test('shoulder press: shrug / hips / knees never raise joint risk; elbow flare and back arch still do', () => {
  const press = (keys, reason = null) => sess({ exercise_type: 'dumbbell_shoulder_press', camera_view: 'diagonal', active_seconds: 14,
    reps: [1, 2, 3, 4, 5].map(() => (reason ? { ...rep(keys), valid: false, rejected_reason: reason } : rep(keys))) })
  assert.equal(sessionJoints(press(['shrug_left', 'shrug_right'])).worst.score, 0)                 // was Medium 45 in the E2E run
  assert.equal(sessionJoints(press(['hips_moving', 'knees_moving'])).worst.score, 0)
  assert.equal(sessionJoints(press([], 'shrug')).worst.score, 0)                                   // rejected for a cue-only check
  assert.ok(sessionJoints(press(['elbow_flare_left'])).joints.find((j) => j.region === 'shoulder').score > 30)
  assert.ok(sessionJoints(press(['back_arch'])).joints.find((j) => j.region === 'spine').score > 30)
  // other exercises unchanged: a curl's shrug still counts
  const curl = sess({ exercise_type: 'dumbbell_bicep_curl', active_seconds: 14, reps: [1, 2, 3, 4, 5].map(() => rep(['shrug_left'])) })
  assert.ok(sessionJoints(curl).joints.find((j) => j.region === 'shoulder').score > 0)
})

test('front and back use the same rules (parity)', () => {
  const py = readFileSync(new URL('../../motionforge-backend/app/injury/catalog.py', import.meta.url), 'utf8')
  assert.match(py, new RegExp(`TRACKER_SET_MIN_REPS = ${INJURY.TRACKER_SET_MIN_REPS}\\b`))
  const p = INJURY_IGNORED_CHECKS.dumbbell_shoulder_press
  assert.ok(py.includes(`"dumbbell_shoulder_press": {"checks": ${JSON.stringify(p.checks).replace(/,/g, ', ')}, "reasons": ${JSON.stringify(p.reasons).replace(/,/g, ', ')}}`))
  assert.deepEqual(Object.keys(INJURY_IGNORED_CHECKS), ['dumbbell_shoulder_press'])
})
