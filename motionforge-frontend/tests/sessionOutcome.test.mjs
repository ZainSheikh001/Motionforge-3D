// Session score + outcome + summary: the summary shows what actually happened.
// Unit tests for utils/sessionScoring.js, badge/XP eligibility, the summary component for each
// outcome (server-rendered), and replayed sessions through the real pipeline
// (movementSession → buildSessionRecord → summaryView), incl. live score == summary score.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { scoreSession, sessionOutcome, scoreLabel, xpEligibility, summaryView, repScore } from '../src/utils/sessionScoring.js'
import { summaryXp } from '../src/utils/gamificationDisplay.js'
import { calculateSessionScore } from '../src/utils/accuracyScorer.js'
import { buildSessionRecord, injuryForRecord, newClientSessionId, isCompleted } from '../src/utils/sessionRecord.js'
import { simulate } from '../scripts/lib/exerciseSim.mjs'
import { createMovementSession } from '../src/utils/movementSession.js'
import SessionSummaryContent from '../src/components/workout/SessionSummaryContent.jsx'

const rep = (valid, acc, rejected_reason = null, extra = {}) => ({ valid, accuracy_score: acc, rejected_reason: valid ? null : rejected_reason ?? 'partial_range', errors: [], ...extra })

// ── scoring units ────────────────────────────────────────────────────────────
test('no attempts → no score (null), never 100 or 0', () => {
  for (const input of [{}, { reps: [] }, { reps: [], activeSeconds: 60 }, { reps: [], activeSeconds: 60, mismatchSeconds: 50 }]) {
    const s = scoreSession(input)
    assert.equal(s.score, null)
    assert.equal(s.reason, 'no_attempts')
  }
  assert.equal(calculateSessionScore([]), null)
  assert.equal(scoreLabel(null).label, 'No score')
  assert.notEqual(scoreLabel(null).label, 'Excellent')
})

test('0 attempts: outcome depends on what happened', () => {
  const base = { attempts: 0, valid: 0, score: null, durationSeconds: 60 }
  assert.equal(sessionOutcome({ ...base, activeSeconds: 30, movingShare: 0.05 }).outcome, 'no_movement')
  assert.equal(sessionOutcome({ ...base, activeSeconds: 55, mismatchShare: 0.8, movingShare: 0.9 }).outcome, 'wrong_exercise')
  assert.equal(sessionOutcome({ ...base, activeSeconds: 10, durationSeconds: 10 }).outcome, 'too_short')
  assert.deepEqual(sessionOutcome({ ...base, activeSeconds: 5, outOfFrameShare: 0.9 }), { outcome: 'no_movement', reason: 'out_of_frame' })
})

test('5 rejected reps at 40% → 40, needs_work, 0 valid', () => {
  const s = scoreSession({ reps: Array.from({ length: 5 }, () => rep(false, 40)), activeSeconds: 40 })
  assert.equal(s.score, 40)
  assert.equal(s.valid, 0)
  assert.equal(sessionOutcome({ ...s, activeSeconds: 40, durationSeconds: 45 }).outcome, 'needs_work')
})

test('8 valid at 90% + 2 rejected at 30% → 78 (every attempt counts)', () => {
  const s = scoreSession({ reps: [...Array.from({ length: 8 }, () => rep(true, 90)), rep(false, 30), rep(false, 30)], activeSeconds: 60 })
  assert.equal(s.score, 78)
  assert.equal(sessionOutcome({ ...s, activeSeconds: 60, durationSeconds: 70 }).outcome, 'completed')
})

test('3 valid reps, score 55 → completed and counted in analytics (low scores shown, not hidden)', () => {
  const reps = [rep(true, 55), rep(true, 55), rep(true, 55)]
  const s = scoreSession({ reps, activeSeconds: 30 })
  assert.equal(s.score, 55)
  assert.deepEqual(sessionOutcome({ ...s, activeSeconds: 30, durationSeconds: 35 }), { outcome: 'completed', reason: 'low_score' })
  const record = recordWith({ reps_valid: 3, reps, accuracy_avg: 55, active_seconds: 30, outcome: 'completed', outcome_reason: 'low_score' })
  assert.equal(isCompleted(record), true)
  const view = summaryView(record)
  assert.equal(view.headline, 'Session complete: keep practising')
  assert.equal(view.icon, 'warn')
  assert.equal(view.celebrate, false)
  assert.equal(view.score.label, 'Poor')
  assert.ok(view.advice.length >= 1)
  assert.equal(view.xp.eligible, true)                      // completed → earns XP (the amount comes from the backend)
})

test('different movement for 60% of active time caps the score at ≤ 40', () => {
  const s = scoreSession({ reps: [rep(true, 95), rep(true, 95), rep(true, 95)], activeSeconds: 50, mismatchSeconds: 30 })
  assert.ok(s.score <= 40, String(s.score))
  assert.equal(s.capped, true)
  assert.equal(s.rawScore, 95)
})

test('a rep rejected as a different movement scores 0', () => {
  assert.equal(repScore(rep(false, 70, 'different_movement')), 0)
  assert.equal(repScore(rep(false, 40, 'partial_range')), 40)
  assert.equal(repScore(rep(false, 92, 'partial_range')), 50)           // not counted → never good form
  assert.equal(repScore(rep(true, 92)), 92)
  assert.equal(scoreSession({ reps: [rep(true, 90), rep(false, 70, 'different_movement')], activeSeconds: 30 }).score, 45)
})

// ── badge / XP eligibility ───────────────────────────────────────────────────
const recordWith = (o) => ({
  exercise_type: 'squat', reps_valid: 0, reps_rejected: 0, accuracy_avg: null, active_seconds: 60, duration_seconds: 70,
  rejected_reasons: {}, error_counts: {}, mismatch_episodes: [], reps: [], injury: null, outcome: 'completed',
  started_at: '2026-10-13T10:00:00Z', client_session_id: 'x', ...o,
})

test('XP eligibility: completed sessions only — the amounts come from the backend', () => {
  assert.deepEqual(xpEligibility(recordWith({ outcome: 'completed', reps_valid: 3 })), { eligible: true, message: null })
  for (const outcome of ['needs_work', 'wrong_exercise', 'no_movement', 'too_short']) {
    const x = xpEligibility(recordWith({ outcome, reps_valid: 0 }))
    assert.equal(x.eligible, false)
    assert.match(x.message, /No XP: no valid reps/)
  }
  assert.equal(xpEligibility(recordWith({ outcome: 'completed', reps_valid: 0 })).eligible, false)
})

// ── summary component per outcome ────────────────────────────────────────────
function render(record) {
  const view = summaryView(record)
  const html = renderToString(createElement(MemoryRouter, null,
    createElement(SessionSummaryContent, { record, view, exerciseName: 'Squat', planEntry: null, syncState: null,
      xp: summaryXp({ eligible: view.xp.eligible, events: null, syncState: null }) })))
  return { html, view }
}
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ')
const statValue = (html, label) => text(html.split(`data-testid="stat-${label}"`)[1].split('</p>')[0].replace(/^[^>]*>/, ''))

test('summary component: the headline and visuals follow the outcome', () => {
  const cases = [
    [recordWith({ outcome: 'completed', reps_valid: 8, reps_rejected: 2, accuracy_avg: 82, reps: Array.from({ length: 10 }, (_, i) => rep(i < 8, 82)) }), 'Session Complete', 'trophy', true],
    [recordWith({ outcome: 'completed', outcome_reason: 'low_score', reps_valid: 3, reps_rejected: 2, accuracy_avg: 52, rejected_reasons: { partial_range: 2 }, reps: Array.from({ length: 5 }, (_, i) => rep(i < 3, 52)) }), 'Session complete: keep practising', 'warn', false],
    [recordWith({ outcome: 'needs_work', reps_rejected: 5, accuracy_avg: 40, rejected_reasons: { partial_range: 5 } }), 'Session ended — no reps counted', 'warn', false],
    [recordWith({ outcome: 'wrong_exercise', accuracy_avg: null, mismatch_episodes: [{ detected_as: 'dumbbell_bicep_curl', start_ms: 0, duration_ms: 45000 }] }), "This didn't look like a Squat", 'warn', false],
    [recordWith({ outcome: 'no_movement', outcome_reason: 'still', accuracy_avg: null }), "We couldn't see a workout", 'camera', false],
    [recordWith({ outcome: 'too_short', accuracy_avg: null, active_seconds: 9 }), 'Session too short to score', 'clock', false],
  ]
  for (const [record, headline, icon, trophy] of cases) {
    const { html, view } = render(record)
    const t = text(html)
    assert.ok(t.includes(headline), `${record.outcome}: ${headline}`)
    assert.equal(view.icon, icon)
    assert.equal(html.includes('data-icon="trophy"'), trophy, `${record.outcome}: trophy`)
    // a good completed session is marked on the hero (view.celebrate); 🎉 / confetti are kept for all-sets-done and level-up
    assert.equal(html.includes('data-celebrate="true"'), record.outcome === 'completed' && record.accuracy_avg >= 75)
    assert.equal(t.includes('🎉'), false)
    assert.equal(t.includes('Excellent'), false)
    if (record.outcome !== 'completed') {
      assert.ok(t.includes('No XP'), `${record.outcome}: No XP`)
      assert.ok(!html.includes('data-testid="badge"'), `${record.outcome}: no badge`)
      assert.ok(!t.includes('badge condition met'))
      assert.equal(statValue(html, 'Valid Reps').trim(), '0', `${record.outcome}: Valid Reps 0`)
    }
    if (record.accuracy_avg == null) assert.ok(t.includes('No score'), `${record.outcome}: No score`)
    if (record.outcome_reason === 'low_score') assert.ok(html.includes('data-testid="advice"') && t.includes('Poor'), 'low score: advice + Poor')
  }
  const wrong = render(cases[3][0])
  assert.ok(text(wrong.html).includes('Different movement detected: 45 s (detected as Dumbbell Bicep Curl)'))
})

// ── replayed sessions through the real pipeline ──────────────────────────────
/** What the live page does: session per frame, live score each frame, record at End. */
function replay(selected, segments, opts = {}) {
  const frames = simulate(segments, opts)
  const s = createMovementSession(selected)
  const reps = []
  let activeMs = 0, prevT = null, live = null
  for (const f of frames) {
    const fr = f.angles ? s.onFrame(f.angles, f.visibility, f.t) : s.onNoPose(f.t)
    if (f.angles && prevT != null) activeMs += Math.min(250, f.t - prevT)
    prevT = f.angles ? f.t : null
    reps.push(...(fr.newReps ?? []))
    if (f.angles) live = scoreSession({ reps, activeSeconds: activeMs / 1000, mismatchSeconds: s.mismatchMs(f.t) / 1000 }).score
  }
  const end = frames.at(-1).t
  const summary = s.summary(end)
  const start = new Date('2026-10-13T10:00:00Z')
  const record = buildSessionRecord({
    clientSessionId: newClientSessionId(), startedAt: start, endedAt: new Date(start.getTime() + end), activeMs,
    mode: 'gym', exerciseType: selected, summary, sessionStartPerf: 0, injury: injuryForRecord(10, summary.errorCounts),
  })
  return { record, view: summaryView(record), live, liveReps: reps.length }
}

test('(a) squat selected, only curls → wrong_exercise, no score, 0 valid', () => {
  const { record, view } = replay('squat', [{ exercise: 'dumbbell_bicep_curl', reps: 20, restMs: 400 }])
  assert.equal(record.reps_valid, 0)
  assert.equal(record.outcome, 'wrong_exercise')
  assert.equal(view.score.text, record.accuracy_avg == null ? 'No score' : view.score.text)
  assert.ok(record.accuracy_avg == null || record.accuracy_avg < 60, String(record.accuracy_avg))
  assert.equal(isCompleted(record), false)
  assert.equal(view.xp.eligible, false)
  assert.notEqual(view.headline, 'Session Complete')
})

test('(b) all shallow squats → needs_work, low score, "partial range", live == summary', () => {
  const r = replay('squat', [{ exercise: 'squat', reps: 10, depth: 0.55, restMs: 400 }, { movement: 'stand', reps: 1, repMs: 1200 }])
  assert.equal(r.record.reps_valid, 0)
  assert.ok(r.record.reps_rejected >= 8)
  assert.equal(r.record.outcome, 'needs_work')
  assert.ok(r.record.accuracy_avg < 60, String(r.record.accuracy_avg))
  assert.equal(r.view.reps.reasons[0].reason, 'partial_range')
  assert.match(r.view.advice[0], /shallow/)
  assert.equal(r.liveReps, r.record.reps.length)
  assert.equal(r.live, r.record.accuracy_avg)
})

test('(c) 8 good + 2 shallow squats → completed, score = mean of the 10 rep scores, live == summary', () => {
  const r = replay('squat', [{ exercise: 'squat', reps: 8, restMs: 400 }, { exercise: 'squat', reps: 2, depth: 0.55, restMs: 400 }, { movement: 'stand', reps: 1, repMs: 1200 }])
  assert.equal(r.record.reps_valid, 8)
  assert.equal(r.record.reps.length, 10)
  const mean = Math.round((r.record.reps.reduce((a, x) => a + x.accuracy_score, 0) / 10) * 10) / 10
  assert.equal(r.record.accuracy_avg, mean)
  assert.equal(r.record.outcome, 'completed')
  assert.equal(r.view.headline, 'Session Complete')
  assert.equal(r.live, r.record.accuracy_avg)
})

test('(d) standing still for 30 s → no_movement, no score', () => {
  const { record, view } = replay('squat', [{ movement: 'stand', reps: 12, repMs: 2500 }])
  assert.equal(record.outcome, 'no_movement')
  assert.equal(record.accuracy_avg, null)
  assert.equal(view.score.text, 'No score')
  assert.equal(view.reps.valid, 0)
})

test('(e) a 10 s session → too_short', () => {
  const { record, view } = replay('squat', [{ exercise: 'squat', reps: 3, restMs: 200 }])
  assert.ok(record.active_seconds < 20, String(record.active_seconds))
  assert.equal(record.outcome, 'too_short')
  assert.equal(view.headline, 'Session too short to score')
  assert.equal(isCompleted(record), false)
})
