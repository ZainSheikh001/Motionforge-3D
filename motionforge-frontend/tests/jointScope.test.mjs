// Joint scope (2026-12-06): a session's risk counts only the joints its exercise loads; wrong-exercise time and cues
// never count; the live indicator, the Session Summary and the body map use the same joint scores and thresholds.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { simulate } from '../scripts/lib/exerciseSim.mjs'
import { createMovementSession } from '../src/utils/movementSession.js'
import { _setModelForTesting, classifyExercise } from '../src/utils/exerciseClassifier.js'
import { sessionInjury } from '../src/utils/injuryRisk.js'
import { sessionJoints, buildInjurySummary } from '../src/utils/injuryTracker.js'
import { buildSessionRecord, newClientSessionId } from '../src/utils/sessionRecord.js'
import { INJURY_EXERCISE_REGIONS } from '../src/utils/constants.js'

_setModelForTesting(JSON.parse(readFileSync(new URL('../src/utils/exerciseClassifierModel.json', import.meta.url), 'utf8')))
const classify = (a) => (a ? classifyExercise(a) : null)

/** The reported bug: a curl session where the user squats ("This looks like Squat, not Bicep Curl"). */
function curlThenSquat() {
  const frames = simulate([{ exercise: 'dumbbell_bicep_curl', reps: 3, restMs: 300 }, { exercise: 'squat', reps: 6, fault: 'knee_valgus' }])
  const s = createMovementSession('dumbbell_bicep_curl', { classify })
  const out = []
  for (const f of frames) out.push({ t: f.t, fr: f.angles ? s.onFrame(f.angles, f.visibility, f.t) : s.onNoPose(f.t) })
  return { frames, s, out }
}

test('the bug: curl session with squat-like movement → flagged, but never knee risk and never "High"', () => {
  const { out } = curlThenSquat()
  assert.ok(out.some((x) => x.fr.mismatch?.active), 'the squatting was flagged as another exercise')
  for (const { fr } of out) {
    if (!fr.injury) continue
    assert.notEqual(fr.injury.level, 'HIGH')
    assert.ok(!('knee' in fr.injury.regions), JSON.stringify(fr.injury.regions))
    assert.ok(fr.injury.score <= 60)                                     // the page's "High form risk" line needs > 60
  }
})

test('the one-line fix: cues during a mismatch never reach error_counts', () => {
  const { frames, out } = curlThenSquat()
  const i = out.findIndex((x) => x.fr.mismatch?.active)
  // the same frames up to the moment the mismatch became active, in a fresh session
  const s2 = createMovementSession('dumbbell_bicep_curl', { classify })
  for (const f of frames.slice(0, i + 1)) f.angles ? s2.onFrame(f.angles, f.visibility, f.t) : s2.onNoPose(f.t)
  const before = s2.summary(frames[i].t).errorCounts
  const { s } = curlThenSquat()
  const after = s.summary(frames.at(-1).t).errorCounts
  assert.deepEqual(after, before)                                         // nothing added while it stayed active
  const src = readFileSync(new URL('../src/utils/movementSession.js', import.meta.url), 'utf8')
  assert.match(src, /for \(const k of shownNow\) if \(!shownPrev\.has\(k\) && !mm\.active\) errorCounts\[k\]/)
})

test('the saved record of that session: only the curl\'s joints (shoulder / elbow, back), knee never', () => {
  const { frames, s } = curlThenSquat()
  const end = frames.at(-1).t
  const summary = s.summary(end)
  const start = new Date('2026-12-06T08:00:00Z')
  const rec = buildSessionRecord({ clientSessionId: newClientSessionId(), startedAt: start, endedAt: new Date(start.getTime() + end),
    activeMs: end, mode: 'gym', exerciseType: 'dumbbell_bicep_curl', summary, sessionStartPerf: 0, injury: summary.injury })
  assert.deepEqual(Object.keys(rec.injury.regions).sort(), ['shoulder', 'spine'])
  assert.notEqual(rec.injury.overall_level, 'HIGH')
  const j = sessionJoints({ ...rec, started_at: start.toISOString() })
  assert.ok(j.joints.every((x) => x.region !== 'knee'))
})

const rep = (keys, ms, i) => ({ valid: true, rejected_reason: null, duration_ms: ms, end_t: i * 3000,
  errors: keys.map((k) => ({ key: k, duration_ms: ms * 0.4 })) })

test('live panel, Summary card and body map agree for the same session (same reps, same active time)', () => {
  const reps = [0, 1, 2, 3, 4, 5].map((i) => rep(i % 2 ? ['knee_valgus'] : ['forward_lean'], 2500, i + 1))
  const record = { id: 's1', exercise_type: 'squat', camera_view: 'front', started_at: '2026-12-06T07:00:00Z', active_seconds: 30, reps, mismatch_episodes: [] }
  const live = sessionInjury({ exercise: 'squat', reps, activeMs: 30000, cameraView: 'front' })
  const summaryCard = sessionJoints(record)
  const map = buildInjurySummary([record], { now: '2026-12-06T08:00:00Z', today: '2026-12-06' }).latest_session
  for (const j of summaryCard.joints) {
    assert.equal(live.regions[j.region], j.score, j.region)
    assert.equal(map.regions[j.region].score, j.score, j.region)
    assert.equal(map.regions[j.region].level, j.level, j.region)
  }
  assert.deepEqual(summaryCard.joints.map((j) => j.region), INJURY_EXERCISE_REGIONS.squat)
  assert.equal(live.score, summaryCard.worst.score)
})

test('a fault mapped to a joint the exercise doesn\'t load never counts (side bend: back only)', () => {
  const reps = [1, 2, 3].map((i) => rep(['shrug_left'], 2000, i))           // shrug → shoulder, not loaded by a side bend
  const live = sessionInjury({ exercise: 'dumbbell_side_bend', reps, activeMs: 9000 })
  assert.deepEqual(Object.keys(live.regions), ['spine'])
  assert.equal(live.score, 0)
  const map = buildInjurySummary([{ id: 'x', exercise_type: 'dumbbell_side_bend', started_at: '2026-12-06T07:00:00Z', active_seconds: 30, reps, mismatch_episodes: [] }],
    { now: '2026-12-06T08:00:00Z', today: '2026-12-06' }).latest_session
  assert.equal(map.regions.shoulder.score, null)
})

test('the live panel and the Summary show "This session" with only the exercise\'s joints', async () => {
  const React = await import('react')
  const { renderToString } = await import('react-dom/server')
  const { MemoryRouter } = await import('react-router-dom')
  const { default: LiveFlagBanner } = await import('../src/components/injury/LiveFlagBanner.jsx')
  const { SessionBodyCheckLine } = await import('../src/components/injury/BodyCheckLine.jsx')
  const { liveJoints } = await import('../src/utils/injuryRisk.js')
  const reps = [1, 2, 3, 4].map((i) => rep(['knee_valgus'], 2500, i))
  const html = renderToString(React.createElement(LiveFlagBanner, { reps, exercise: 'dumbbell_bicep_curl', onEndSet: () => {} }))
  assert.match(html, /data-testid="live-joints"/)
  assert.match(html, /This session/)
  assert.doesNotMatch(html, /Knee/)                                           // a curl never shows the knee
  assert.match(html, /Shoulder \/ elbow/)
  assert.deepEqual(liveJoints('squat', []).loaded, ['knee', 'spine'])
  const record = { id: 's', exercise_type: 'squat', camera_view: 'front', started_at: '2026-12-06T07:00:00Z', active_seconds: 12, reps, mismatch_episodes: [] }
  const line = renderToString(React.createElement(MemoryRouter, null, React.createElement(SessionBodyCheckLine, { record })))
  assert.match(line, /This session:/)
  assert.match(line, /Knee/)
  assert.doesNotMatch(line, /Shoulder/)
})
