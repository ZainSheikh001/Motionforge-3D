// Gym vs Athlete modes: shared exercise metadata, mode lists, plan days / volumes / rest, the
// session's mode as selected (never derived from the exercise), Athlete metrics and the
// 60-second challenge. The exercise engine is not touched by any of this.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { EXERCISE_META, EXERCISES_BY_MODE, MODE_EXERCISE_KEYS, VISIBLE_EXERCISES, getExercisesForMode } from '../src/utils/exerciseCatalog.js'
import { getTodayScheduleFromLocalPlan, planDays, planVolume, volumeText, REST_SECONDS } from '../src/utils/workoutPlanGenerator.js'
import { buildSessionRecord, newClientSessionId } from '../src/utils/sessionRecord.js'
import { summaryView } from '../src/utils/sessionScoring.js'
import { simulate } from '../scripts/lib/exerciseSim.mjs'
import { createMovementSession } from '../src/utils/movementSession.js'
import {
  repsPerMinute, consistencyPct, fatigueCheck, computeAthleteMetrics, challengeResult, cachePersonalBest, getCachedPersonalBest,
  challengeRemaining, athleteSummaryText, ATHLETE_METRICS,
} from '../src/utils/athleteMetrics.js'
import SessionSummaryContent from '../src/components/workout/SessionSummaryContent.jsx'

// ── catalog ───────────────────────────────────────────────────────────────────────────────
test('catalog: Gym = exactly 5, Athlete = exactly 4 (no curl; row hidden, shoulder press in its place 2026-12-05), all visible, metadata defined once', () => {
  assert.deepEqual(MODE_EXERCISE_KEYS.gym, ['squat', 'dumbbell_bicep_curl', 'dumbbell_shoulder_press', 'dumbbell_side_bend', 'pushup'])
  assert.deepEqual(MODE_EXERCISE_KEYS.athlete, ['pushup', 'squat', 'dumbbell_shoulder_press', 'dumbbell_side_bend'])
  assert.equal(getExercisesForMode('gym').length, 5)
  assert.equal(getExercisesForMode('athlete').length, 4)
  for (const mode of ['gym', 'athlete']) {
    for (const e of EXERCISES_BY_MODE[mode]) {
      assert.ok(VISIBLE_EXERCISES.includes(e.key), e.key)
      assert.equal(e, EXERCISE_META[e.key], `${e.key}: the shared metadata object, not a copy`)
    }
  }
  // the same exercise in two modes is one object
  assert.equal(EXERCISES_BY_MODE.gym.find((e) => e.key === 'squat'), EXERCISES_BY_MODE.athlete.find((e) => e.key === 'squat'))
  for (const hidden of ['deadlift', 'hip_thrust']) {
    assert.ok(Object.values(MODE_EXERCISE_KEYS).every((keys) => !keys.includes(hidden)), hidden)
  }
  assert.deepEqual(MODE_EXERCISE_KEYS.posture, ['posture_analysis'])
})

// ── plan ──────────────────────────────────────────────────────────────────────────────────
test('plan: valid Gym and Athlete days for every level, goal and days-per-week; no hidden exercise; sets × reps · rest', () => {
  const goals = { gym: ['strength', 'muscle', 'weight', 'active'], athlete: ['stamina', 'calories', 'agility', 'active'] }
  for (const mode of ['gym', 'athlete']) {
    for (const level of ['beginner', 'intermediate', 'advanced']) {
      for (const goal of goals[mode]) {
        for (const days of [3, 4, 5]) {
          let workouts = 0
          for (let d = 0; d < 7; d++) {
            const s = getTodayScheduleFromLocalPlan(mode, { fitness_level: level, workout_goal: goal, days_per_week: days }, d)
            assert.ok(s, `${mode} ${level} ${goal} ${days} day ${d}`)
            assert.ok(s.volume.sets > 0 && s.volume.reps > 0 && s.volume.rest_s > 0)
            if (s.isRest) continue
            workouts++
            assert.ok(s.dayName && s.exercises.length > 0)
            for (const e of s.exercises) {
              assert.ok(MODE_EXERCISE_KEYS[mode].includes(e.key), `${mode}: ${e.key}`)
              assert.ok(VISIBLE_EXERCISES.includes(e.key))
            }
          }
          assert.equal(workouts, days)
        }
      }
    }
  }
  // the styles differ: Gym = fewer reps, longer rest; Athlete = more reps, short rest
  for (const level of ['beginner', 'intermediate', 'advanced']) {
    const g = planVolume('gym', level, 1), a = planVolume('athlete', level, 1)
    assert.ok(g.reps < a.reps && g.rest_s > a.rest_s, level)
    assert.equal(g.rest_s, REST_SECONDS.gym[level])
  }
  assert.match(volumeText(planVolume('gym', 'beginner', 1)), /^3 sets × 8 reps · rest 90 s$/)
  assert.deepEqual(planDays('gym', 'strength').map((d) => d.exercises),
    [['dumbbell_bicep_curl', 'dumbbell_shoulder_press', 'pushup'], ['squat', 'dumbbell_side_bend']])   // press in the row's slot (2026-12-05)
  assert.deepEqual(planDays('athlete', 'stamina').map((d) => d.exercises),
    [['pushup', 'squat'], ['dumbbell_shoulder_press', 'dumbbell_side_bend', 'pushup'], ['squat', 'pushup']])
  assert.ok(planDays('athlete', 'stamina').every((d) => !d.exercises.includes('dumbbell_bicep_curl')))
})

// ── session mode ──────────────────────────────────────────────────────────────────────────
function squatRecord(mode) {
  const frames = simulate([{ movement: 'stand', reps: 1, repMs: 1500 }, { exercise: 'squat', reps: 6, restMs: 500 }, { movement: 'stand', reps: 1, repMs: 2500 }], { seed: 3 })
  const s = createMovementSession('squat')
  for (const f of frames) s.onFrame(f.angles, f.visibility, f.t)
  const end = frames.at(-1).t
  const start = new Date('2026-10-15T10:00:00Z')
  return buildSessionRecord({ clientSessionId: newClientSessionId(), startedAt: start, endedAt: new Date(start.getTime() + end),
    activeMs: end, mode, exerciseType: 'squat', summary: s.summary(end), sessionStartPerf: 0, injury: null })
}

test('a squat session in Athlete stores mode "athlete"; in Gym, "gym"', () => {
  const a = squatRecord('athlete'), g = squatRecord('gym')
  assert.equal(a.mode, 'athlete')
  assert.equal(g.mode, 'gym')
  // the engine's verdicts are identical whatever the mode
  assert.equal(a.reps_valid, g.reps_valid)
  assert.equal(computeAthleteMetrics(g), null, 'no athlete metrics for Gym')
  assert.ok(computeAthleteMetrics(a).reps_per_min > 0)
})

// ── athlete metrics ───────────────────────────────────────────────────────────────────────
const rep = (accuracy, key = 100, valid = true) => ({ valid, accuracy_score: accuracy, key_metric: key })

test('reps per minute = valid reps / active minutes', () => {
  assert.equal(repsPerMinute(20, 60), 20)
  assert.equal(repsPerMinute(15, 90), 10)
  assert.equal(repsPerMinute(5, 0), null)
})

test('consistency: share of valid reps within ±10% of the median key metric', () => {
  assert.equal(consistencyPct([rep(90, 100), rep(90, 105), rep(90, 95), rep(90, 130)]), 75)
  assert.equal(consistencyPct([rep(90, 100), rep(90, 100)]), null, 'too few reps')
})

test('fatigue: clear drop → message; no drop → no message; too few reps → hidden', () => {
  const drop = fatigueCheck([95, 94, 93, 90, 85, 82, 80, 79, 78].map((a) => rep(a)))
  assert.ok(drop.drop >= 10)
  assert.equal(drop.message, ATHLETE_METRICS.FATIGUE_MESSAGE)
  const steady = fatigueCheck([90, 91, 89, 90, 92, 88].map((a) => rep(a)))
  assert.ok(steady.drop < 10)
  assert.equal(steady.message, null)
  assert.equal(fatigueCheck([90, 80, 70, 60, 50].map((a) => rep(a))), null)
})

test('athlete metrics use valid reps only', () => {
  const m = computeAthleteMetrics({ mode: 'athlete', active_seconds: 60,
    reps: [rep(90), rep(90), rep(30, 50, false), rep(90), rep(90, 101)] })
  assert.equal(m.reps_per_min, 4)
  assert.equal(m.consistency_pct, 100)
  assert.equal(athleteSummaryText(m), '4 reps/min · 100% consistent')
})

// ── 60-second challenge ───────────────────────────────────────────────────────────────────
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) } }

test('60-s challenge ends at 60 s; the device result is provisional, the personal best cache is per user + exercise', () => {
  assert.equal(challengeRemaining(0, 59_000), 1)
  assert.equal(challengeRemaining(0, 60_000), 0)
  assert.equal(challengeRemaining(0, 75_000), 0)
  // provisional result from the last best the SERVER reported (the server decides on sync —
  // backend tests/test_modes.py::test_challenge_personal_best_is_decided_by_the_server)
  assert.deepEqual(challengeResult(18, null), { duration_s: 60, score: 18, personal_best: 18, previous_best: null, new_best: true })
  assert.deepEqual(challengeResult(15, 18), { duration_s: 60, score: 15, personal_best: 18, previous_best: 18, new_best: false })
  assert.equal(challengeResult(22, 18).new_best, true)
  const st = memStorage()
  cachePersonalBest(st, 'u1', 'pushup', 22)
  cachePersonalBest(st, 'u1', 'pushup', null)          // nothing from the server: cache untouched
  assert.equal(getCachedPersonalBest(st, 'u1', 'pushup'), 22)
  assert.equal(getCachedPersonalBest(st, 'u1', 'squat'), null, 'per exercise')
  assert.equal(getCachedPersonalBest(st, 'u2', 'pushup'), null, 'per user')
})

// ── summary card ──────────────────────────────────────────────────────────────────────────
test('Session Summary: "Athlete stats" card for Athlete sessions only', () => {
  const render = (record) => renderToString(createElement(MemoryRouter, null, createElement(SessionSummaryContent, {
    record, view: summaryView(record), exerciseName: 'Squat', planEntry: null, syncState: 'synced', xp: { state: 'none' } })))
  const a = squatRecord('athlete')
  a.athlete_metrics = computeAthleteMetrics(a, { challenge: { duration_s: 60, score: 6, personal_best: 6, previous_best: null, new_best: true } })
  const htmlA = render(a)
  assert.match(htmlA, /Athlete stats/)
  assert.match(htmlA, /Max reps in (<!-- -->)?60(<!-- -->)? s/)
  assert.match(htmlA, /New personal best/)
  // not synced yet: the personal best waits for the server
  const pending = renderToString(createElement(MemoryRouter, null, createElement(SessionSummaryContent, {
    record: a, view: summaryView(a), exerciseName: 'Squat', planEntry: null, syncState: 'pending', xp: { state: 'none' } })))
  assert.match(pending, /Personal best updates when your session syncs/)
  assert.doesNotMatch(render(squatRecord('gym')), /Athlete stats/)
})
