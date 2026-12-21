// Regression tests from the manual end-to-end run (squat, Gym mode, 14 Oct) — one block per bug.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { parseTime, relativeTime, sessionDate, SELECTABLE_EXERCISES } from '../src/utils/sessionDisplay.js'
import {
  planRotation, debugDayOverride, localDateStr, mergeCompletionEntry, getTodayScheduleFromLocalPlan,
} from '../src/utils/workoutPlanGenerator.js'
import { VISIBLE_EXERCISES, getExercisesForMode } from '../src/utils/exerciseCatalog.js'
import { shownScore, summaryView } from '../src/utils/sessionScoring.js'
import { rankCardText } from '../src/utils/gamificationDisplay.js'
import { sessionInjury, isSafetyError } from '../src/utils/injuryRisk.js'
import { simulate } from '../scripts/lib/exerciseSim.mjs'
import { createMovementSession } from '../src/utils/movementSession.js'
import { buildSessionRecord, newClientSessionId } from '../src/utils/sessionRecord.js'
import NextGoalCard from '../src/components/ui/NextGoalCard.jsx'

const text = (h) => h.replace(/<!-- -->/g, '').replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/\s+/g, ' ')

// ── 1: timezone ──────────────────────────────────────────────────────────────
test('1: a timestamp without an offset is UTC, never local time ("5 h ago" in PKT)', () => {
  const finished = '2026-10-14T18:50:50.608000'                     // what the old API returned
  const now = new Date(Date.parse('2026-10-14T18:50:50.608Z') + 30_000)
  assert.equal(parseTime(finished).toISOString(), '2026-10-14T18:50:50.608Z')
  assert.equal(relativeTime(finished, now), 'Just now')
  assert.equal(relativeTime('2026-10-14T18:50:50.608Z', now), 'Just now')
  assert.equal(relativeTime('2026-10-14T23:50:50.608+05:00', now), 'Just now')
  assert.equal(parseTime('2026-10-14').getTime(), Date.parse('2026-10-14'))   // a plain date stays a date
  assert.ok(sessionDate(finished, now).startsWith('Today'))
})

// ── 5: next goal ─────────────────────────────────────────────────────────────
test('5: the Next Goal card takes title, XP, progress and message from ONE goal', () => {
  const goal = { type: 'challenge', key: 'clean_knees_30', name: 'Clean Knees', xp_reward: 300, progress: 15, target: 18,
    progress_percent: 83.3, message: 'Complete 3 more clean squats to finish Clean Knees and earn 300 XP' }
  const t = text(renderToString(createElement(MemoryRouter, null, createElement(NextGoalCard, { goal, message: goal.message }))))
  assert.ok(t.includes('Clean Knees') && t.includes('+300 XP') && t.includes('83%') && t.includes('3 more clean squats'))
  assert.ok(!t.includes('Week Warrior') && !t.includes('150'))
})

// ── 6: plan ──────────────────────────────────────────────────────────────────
test('6a: plans and the picker never offer a hidden exercise', () => {
  assert.ok(!VISIBLE_EXERCISES.includes('hip_thrust') && !VISIBLE_EXERCISES.includes('deadlift'))
  assert.deepEqual(SELECTABLE_EXERCISES, VISIBLE_EXERCISES)
  for (const mode of ['gym', 'athlete']) {
    for (const goal of ['strength', 'muscle', 'weight', 'active', 'stamina', 'calories', 'agility']) {
      const rot = planRotation(mode, goal)
      assert.ok(rot.length > 0 && rot.every((day) => day.length > 0))
      assert.ok(rot.flat().every((k) => VISIBLE_EXERCISES.includes(k)), `${mode}/${goal}: ${rot.flat()}`)
    }
  }
  assert.ok(getExercisesForMode('gym').every((e) => VISIBLE_EXERCISES.includes(e.key)))
  // Today's Workout, whatever the day
  for (let d = 0; d < 7; d++) {
    const today = getTodayScheduleFromLocalPlan('gym', { fitness_level: 'beginner', workout_goal: 'weight', days_per_week: 5 })
    assert.ok(!today.exercises.some((e) => e.key === 'hip_thrust' || e.key === 'deadlift'))
  }
})

test('6b: the day override exists only behind ?debug=1; dates are local', () => {
  assert.equal(debugDayOverride(''), null)
  assert.equal(debugDayOverride('?day=1'), null)
  assert.equal(debugDayOverride('?debug=1'), null)
  assert.equal(debugDayOverride('?debug=1&day=1'), 1)
  assert.equal(debugDayOverride('?debug=1&day=9'), null)
  const lateNight = new Date(2026, 9, 15, 2, 30)                     // 02:30 local on the 15th
  assert.equal(localDateStr(lateNight), '2026-10-15')
})

test('6c: plan progress sums valid reps of today\'s COMPLETED sessions only, once each', () => {
  const today = { isRest: false, exercises: [{ key: 'squat', name: 'Squat' }], volume: { label: '3 × 10' } }
  const s = (cid, reps, completed, accuracy = 90) => ({ client_session_id: cid, exerciseType: 'squat', repCount: reps, accuracy, durationMs: 60_000, completed })
  let e = mergeCompletionEntry(null, s('a', 7, true), today)                // 14:58 — completed, 7
  e = mergeCompletionEntry(e, s('b', 5, false, 100), today)                 // 17:16 — too_short: ignored
  assert.equal(e.reps_done, 7)
  e = mergeCompletionEntry(e, s('c', 10, true, 66), today)                  // 18:47 — completed, 10
  assert.equal(e.reps_done, 17)
  assert.equal(e.reps_target, 30)
  assert.equal(mergeCompletionEntry(e, s('c', 10, true, 66), today).reps_done, 17)   // re-rendered: not twice
  assert.equal(e.accuracy, Math.round((7 * 90 + 10 * 66) / 17))
  assert.equal(mergeCompletionEntry(null, s('x', 5, false), today), null)   // only an incomplete session: nothing
})

// ── 8: incomplete sessions show no score ─────────────────────────────────────
test('8: too_short / no_movement / wrong_exercise rows show "No score", never 100 %', () => {
  const row = (o) => ({ status: 'incomplete', accuracy_avg: 100, ...o })
  for (const outcome of ['too_short', 'no_movement', 'wrong_exercise']) assert.equal(shownScore(row({ outcome })), null)
  assert.equal(shownScore(row({ outcome: undefined })), null)                // old row without an outcome
  assert.equal(shownScore({ status: 'incomplete', outcome: 'needs_work', accuracy_avg: 40 }), 40)   // low score stays
  assert.equal(shownScore({ status: 'completed', outcome: 'completed', accuracy_avg: 88.3 }), 88.3)
  const v = summaryView({ exercise_type: 'squat', outcome: 'too_short', reps_valid: 5, reps_rejected: 0, accuracy_avg: 100,
    active_seconds: 12, duration_seconds: 15, rejected_reasons: {}, error_counts: {}, mismatch_episodes: [], reps: [] })
  assert.equal(v.score.text, 'No score')
  assert.equal(v.score.note, 'Too little activity to score')
})

// ── 9: hidden on the leaderboard ─────────────────────────────────────────────
test('9: hidden → "You\'re hidden" and no rank anywhere on the card', () => {
  const t = rankCardText({ hidden: true, rank: null, ranked_users: 0, percentile: null, xp: 120 }, 'week')
  assert.match(t, /hidden from the leaderboard/)
  assert.ok(!t.includes('#') && !/of \d/.test(t))
})

// ── 10: injury risk ──────────────────────────────────────────────────────────
// joint scope (2026-12-06): the session risk is the body map's own per-joint score for the exercise's joints only
// (time past a limit / active time + 3-in-a-row flags) — the old +5 / +10 per cue counter is gone
const vrep = (keys, ms = 2000, extra = {}) => ({ valid: true, duration_ms: ms, end_t: 0, errors_detail: keys.map((k) => ({ key: k, duration_ms: ms })), ...extra })
test('10: knee valgus on every squat rep → the knee joint High; cue counts alone never make a score', () => {
  const reps = [1, 2, 3, 4].map((i) => vrep(['knee_valgus'], 2000, { end_t: i * 2000 }))
  const real = sessionInjury({ exercise: 'squat', reps, activeMs: 8000 })
  assert.deepEqual(real.joints.map((j) => j.region), ['knee', 'spine'])
  assert.equal(real.regions.knee, 100)
  assert.equal(real.level, 'HIGH')
  assert.ok(real.flags.some((f) => f.body_part === 'knee' && /3 reps in a row/.test(f.description)))
  // error counts (cues) with no faulty rep: 0
  assert.equal(sessionInjury({ exercise: 'squat', errorCounts: { knee_valgus: 8 }, reps: [vrep([]), vrep([]), vrep([])], activeMs: 6000 }).score, 0)
  // a curl never scores the knee
  assert.deepEqual(sessionInjury({ exercise: 'dumbbell_bicep_curl', reps: [vrep(['shrug_right'])], activeMs: 4000 }).joints.map((j) => j.region), ['shoulder', 'spine'])
})

test('10: the live indicator and the saved record use the same joint scores (same reps, same active time)', () => {
  const frames = simulate([{ exercise: 'squat', reps: 6, fault: 'knee_valgus', restMs: 400 }, { movement: 'stand', reps: 1, repMs: 1200 }])
  const s = createMovementSession('squat')
  let live = null
  for (const f of frames) { const o = f.angles ? s.onFrame(f.angles, f.visibility, f.t) : s.onNoPose(f.t); if (o.injury) live = o.injury }
  const end = frames.at(-1).t
  const summary = s.summary(end)
  const start = new Date('2026-10-14T18:47:08Z')
  const record = buildSessionRecord({ clientSessionId: newClientSessionId(), startedAt: start, endedAt: new Date(start.getTime() + end),
    activeMs: end, mode: 'gym', exerciseType: 'squat', summary, sessionStartPerf: 0, injury: summary.injury })
  const same = sessionInjury({ exercise: 'squat', reps: record.reps, activeMs: record.active_seconds * 1000, cameraView: record.camera_view })
  assert.equal(record.injury.overall_score, same.score)
  assert.equal(record.injury.overall_level, same.level)
  assert.deepEqual(Object.keys(live.regions), Object.keys(record.injury.regions))      // the same joints live and saved
  assert.ok(live.score >= record.injury.overall_score)                                 // live: the reps' span (≤ active time)
  assert.ok(record.injury.regions.knee > 0)
})

// ── 11: no trophy below 75 ───────────────────────────────────────────────────
test('11: a completed session below 75 gets a neutral icon and no celebration', () => {
  const base = { exercise_type: 'squat', outcome: 'completed', reps_valid: 10, reps_rejected: 1, active_seconds: 195, duration_seconds: 222,
    rejected_reasons: {}, error_counts: {}, mismatch_episodes: [], reps: [] }
  const at = (score) => summaryView({ ...base, accuracy_avg: score })
  assert.deepEqual([at(66).icon, at(66).celebrate], ['check', false])
  assert.deepEqual([at(74.9).icon, at(74.9).celebrate], ['check', false])
  assert.deepEqual([at(55).icon, at(55).celebrate], ['warn', false])
  assert.deepEqual([at(75).icon, at(75).celebrate], ['trophy', true])
})
