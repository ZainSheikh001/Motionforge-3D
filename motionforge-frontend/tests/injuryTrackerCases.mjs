/** Inputs for the injury tracker cases shared with the backend (tests/fixtures/injury_tracker_cases.json).
 *  `node --import ./scripts/esm-loader.mjs tests/injuryTrackerCases.mjs --write` rewrites the fixture from the JS
 *  implementation; tests/injuryTracker.test.mjs fails if the file and the JS output differ, and the backend's
 *  test_injury.py fails if the Python output differs. */
const NOW = '2026-11-29T12:00:00Z'
const TODAY = '2026-11-29'
const at = (daysAgo, h = 10) => new Date(Date.parse(NOW) - daysAgo * 86400000 - (12 - h) * 3600000).toISOString()
const err = (key, duration_ms) => ({ key, first_ms: 100, peak_severity: 1.3, duration_ms })
const rep = (errors = [], o = {}) => ({ valid: true, rejected_reason: null, accuracy_score: 85, duration_ms: 2000, errors, ...o })
const sess = (id, daysAgo, reps, o = {}) => ({ id, started_at: at(daysAgo), active_seconds: 60, exercise_type: 'squat', reps, ...o })

const valgus3 = [rep([err('knee_valgus', 1000)]), rep([err('knee_valgus', 1000)]), rep([err('knee_valgus', 1000)])]
const mixed = [
  rep([err('forward_lean', 600), err('knee_valgus', 500)]),
  rep([err('heel_lift_left', 2500)]),                                         // capped at the rep's 2000 ms
  rep([err('arm_raise', 900)], { valid: false, rejected_reason: 'different_movement' }),   // skipped
  rep([err('knee_valgus', null)]),                                            // untimed
  rep([err('partial_range', 800), err('range', 1e9)], { valid: false, rejected_reason: 'partial_range' }),
]
const heavy = [1, 2, 3].map(() => rep([err('knee_valgus', 2000)]))
const HV = { active_seconds: 20 }                                          // 3 × 2 s valgus in 20 s → knee 65 (High)
const curlRun = [rep([err('upper_arm_swing', 400)]), rep([err('upper_arm_swing', 400)]), rep([]), rep([err('upper_arm_swing', 400)])]

export const CASES = [
  { name: 'one session = not enough data', sessions: [sess('s1', 1, valgus3)], history: [], },
  { name: 'valgus streak flag + weighting + skips', history: [], sessions: [
    sess('s1', 1, valgus3), sess('s2', 5, mixed),
    sess('short', 2, valgus3, { active_seconds: 15 }), sess('posture', 2, [], { exercise_type: 'posture_analysis' }),
    sess('old', 20, valgus3),
  ] },
  { name: 'injury history: 2 in a row flags (shoulder)', history: ['shoulder'], sessions: [
    sess('c1', 2, curlRun, { exercise_type: 'dumbbell_bicep_curl' }), sess('c2', 3, curlRun, { exercise_type: 'dumbbell_bicep_curl' }),
  ] },
  { name: 'trend worse (newer half higher)', history: [], sessions: [
    sess('t1', 12, [rep()]), sess('t2', 10, [rep()]), sess('t3', 3, valgus3), sess('t4', 1, valgus3),
  ] },
  { name: 'trend better', history: [], sessions: [
    sess('b1', 12, valgus3), sess('b2', 10, valgus3), sess('b3', 3, [rep()]), sess('b4', 1, [rep()]),
  ] },
  { name: 'B3: squats filmed from the side → knee not checked (front view needed); spine still scored', history: [], sessions: [
    sess('v1', 1, valgus3, { camera_view: 'side' }), sess('v2', 3, valgus3, { camera_view: 'diagonal' }),
  ] },
  { name: 'B3: one front-view session counts for the knee, the side one does not', history: [], sessions: [
    sess('f1', 1, valgus3, { camera_view: 'front' }), sess('f2', 3, valgus3, { camera_view: 'side' }),
  ] },
  { name: 'B6: one session → its own summary before the 14-day level', history: [], sessions: [sess('one', 1, valgus3)] },
  { name: 'A1: rejected for a joint fault with no recorded error → inferred fault (push-up elbow flare, body swing)', history: [], sessions: [
    sess('r1', 1, [1, 2, 3, 4].map(() => rep([], { valid: false, rejected_reason: 'elbow_flare', duration_ms: 1200 })), { exercise_type: 'pushup', active_seconds: 25 }),
    sess('r2', 2, [rep([], { valid: false, rejected_reason: 'body_swing' }), rep([err('elbow_drift', 300)], { valid: false, rejected_reason: 'arm_swing' }),
      rep([], { valid: false, rejected_reason: 'partial_range' })], { exercise_type: 'dumbbell_bicep_curl', active_seconds: 30 }),
  ] },
  { name: 'A1: side-view squats count the knee when heel lift was recorded (valgus there still ignored)', history: [], sessions: [
    sess('h1', 1, [rep([err('heel_lift_left', 800)]), rep([err('knee_valgus', 900)]), rep([err('heel_lift_left', 800)])], { camera_view: 'side' }),
    sess('h2', 3, [rep()], { camera_view: 'side' }),
  ] },
  { name: 'A4: a curl session with an 18 s squat episode scores like the same session without it', history: [], sessions: [
    sess('m1', 1, curlRun, { exercise_type: 'dumbbell_bicep_curl', active_seconds: 47, mismatch_episodes: [{ detected_as: 'squat', start_ms: 9000, duration_ms: 18000 }] }),
    sess('m2', 2, curlRun, { exercise_type: 'dumbbell_bicep_curl', active_seconds: 29 }),
    sess('m3', 3, [rep()], { exercise_type: 'dumbbell_bicep_curl', active_seconds: 30, mismatch_episodes: [{ detected_as: 'squat', start_ms: 0, duration_ms: 25000 }] }),
  ] },
  { name: '#5: overall from the form score (knee, Medium)', history: [], sessions: [sess('o1', 1, [1, 2, 3].map(() => rep([err('knee_valgus', 2000)]))), sess('o2', 2, [1, 2, 3].map(() => rep([err('knee_valgus', 2000)])))] },
  { name: '#8: a session with no attempt of the exercise says nothing about its joints', history: [], sessions: [
    sess('a1', 1, [rep([err('forward_lean', 1800)]), rep([err('forward_lean', 1800)]), rep([err('forward_lean', 1800)])], { exercise_type: 'dumbbell_side_bend', active_seconds: 20 }),
    sess('a2', 2, [], { exercise_type: 'dumbbell_side_bend', active_seconds: 109 }),
    sess('a3', 3, [rep([err('forward_lean', 900)], { valid: false, rejected_reason: 'different_movement' })], { exercise_type: 'dumbbell_side_bend', active_seconds: 60 }),
  ] },
  { name: 'simple Joint Health: the newest session behind each score is named (last_counted)', history: [],
    sessions: [sess('l1', 1, valgus3), sess('l2', 3, [rep()], { exercise_type: 'dumbbell_bicep_curl' }), sess('l3', 5, valgus3)] },
  // score reset (2026-12-09): a Start check-in at another level sets the band start; later sessions count from there
  { name: 'reset: knee High, answered Medium → 31, then a clean squat lowers it', history: [],
    sessions: [sess('x1', 5, heavy, HV), sess('x2', 4, heavy, HV), sess('x3', 1, [rep(), rep(), rep()])],
    resets: [{ region: 'knee', at: at(2), feel: 'Medium' }, { region: 'spine', at: at(2), feel: 'Low' }] },
  { name: 'reset: an answer at the same level keeps the score', history: [],
    sessions: [sess('y1', 5, heavy, HV), sess('y2', 4, heavy, HV)], resets: [{ region: 'knee', at: at(2), feel: 'High' }] },
  { name: 'reset: two answers — Low (from High), then High (from Low) → 61; an answer before every session is ignored', history: [],
    sessions: [sess('z1', 6, heavy, HV), sess('z2', 5, heavy, HV)],
    resets: [{ region: 'knee', at: at(9), feel: 'Low' }, { region: 'knee', at: at(3), feel: 'Low' }, { region: 'knee', at: at(1), feel: 'High' }] },
]
export const FIXTURE_META = { now: NOW, today: TODAY }

if (process.argv.includes('--write')) {
  const { buildInjurySummary } = await import('../src/utils/injuryTracker.js')
  const { writeFileSync } = await import('node:fs')
  const out = CASES.map((c) => ({ ...c, expected: buildInjurySummary(c.sessions, { now: NOW, today: TODAY, history: c.history, resets: c.resets ?? [] }) }))
  writeFileSync(new URL('../../motionforge-backend/tests/fixtures/injury_tracker_cases.json', import.meta.url),
    JSON.stringify({ ...FIXTURE_META, cases: out }, null, 1) + '\n')
  console.log('wrote', out.length, 'cases')
}
