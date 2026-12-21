// One set = one workout session (utils/setTracker.js): a session runs ONE set and ends itself at
// the set's reps; which set is next comes from today's saved sessions (+ outbox). Setup choices
// per mode, the record fields, the reached-set outcome, My Plan progress.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  createSetTracker, validateCustom, customTarget, readSessionSpec, writeSessionSpec, setRecordFields,
  mergePendingProgress, setLabel, setSummary, setupChoices, SET_TARGET,
} from '../src/utils/setTracker.js'
import { buildSessionRecord, newClientSessionId } from '../src/utils/sessionRecord.js'
import { buildCompletionMap } from '../src/utils/planCompletion.js'
import { ATHLETE_WEEK_VOLUMES, GYM_WEEK_VOLUMES, REST_SECONDS } from '../src/utils/workoutPlanGenerator.js'


const drive = (tr, steps) => steps.flatMap(([v, t]) => tr.update(v, t).events.map((e) => e.type))
const memStorage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) } }

// ── the live set ─────────────────────────────────────────────────────────────────────────
test('Set 1 ends at 10 valid reps: "set complete" then finish exactly once, after ~2 s', () => {
  const tr = createSetTracker({ reps: 10 })
  assert.deepEqual(drive(tr, Array.from({ length: 9 }, (_, i) => [i + 1, i * 1000])), [])
  assert.deepEqual(drive(tr, [[10, 9000]]), ['set_complete'])
  assert.equal(tr.state().counting, false, 'the engine is no longer fed once the set is complete')
  assert.deepEqual(drive(tr, [[10, 9000 + SET_TARGET.COMPLETE_MS - 1]]), [])
  assert.deepEqual(drive(tr, [[10, 9000 + SET_TARGET.COMPLETE_MS], [11, 20_000], [12, 30_000]]), ['finish'])
  assert.equal(tr.reached(), true)
})

test('rejected reps do not count (they never raise the valid count); revoked reps follow it down', () => {
  const tr = createSetTracker({ reps: 10 })
  drive(tr, [[3, 0], [3, 1000], [3, 2000]])                  // shallow / rejected reps in between
  assert.equal(tr.state().repsInSet, 3)
  drive(tr, [[1, 3000]])                                      // a wrong-exercise mismatch revoked 2
  assert.equal(tr.state().repsInSet, 1)
  assert.equal(tr.reached(), false)
})

test('manual End + set reached at the same moment = one session (the page ends once)', () => {
  let saves = 0
  const ended = { current: false }
  const handleEnd = () => { if (ended.current) return; ended.current = true; saves++ }   // LiveWorkoutPage
  const tr = createSetTracker({ reps: 5 })
  drive(tr, [[5, 0]])
  handleEnd()
  for (const e of tr.update(5, SET_TARGET.COMPLETE_MS).events) if (e.type === 'finish') handleEnd()
  assert.equal(saves, 1)
})

test('no set (60-s challenge) never auto-ends', () => {
  const tr = createSetTracker(null)
  assert.deepEqual(drive(tr, Array.from({ length: 50 }, (_, i) => [i, i * 1000])), [])
  assert.equal(tr.state().phase, 'free')
})

// ── which set is next ───────────────────────────────────────────────────────────────────
const T = { sets: 3, reps: 10, rest_s: 90 }
const opts = { exercise: 'squat', source: 'plan', target: T, today: '2026-10-16', localDate: (r) => r.started_at.slice(0, 10) }
const pend = (n, reached, extra = {}) => ({ exercise_type: 'squat', source: 'plan', target: T, set_number: n, target_reached: reached,
  group_id: 'g1', started_at: '2026-10-16T08:00:00Z', ...extra })

test('next start = Set 2; early End repeats the set; after Set 3 "done for today"; new day resets', () => {
  assert.equal(mergePendingProgress({ sets_done: 0, group_id: null }, [], opts).next_set, 1)
  assert.equal(mergePendingProgress({ sets_done: 1, group_id: 'g1' }, [], opts).next_set, 2)                // server
  assert.equal(mergePendingProgress(null, [pend(1, true)], opts).next_set, 2, 'offline: from the outbox')
  assert.equal(mergePendingProgress(null, [pend(1, true), pend(2, false)], opts).next_set, 2, 'early End: Set 2 again')
  const done = mergePendingProgress({ sets_done: 2, group_id: 'g1' }, [pend(3, true)], opts)
  assert.deepEqual([done.done, done.next_set, done.sets_done, done.group_id], [true, null, 3, 'g1'])
  assert.equal(mergePendingProgress(null, [pend(1, true, { started_at: '2026-10-15T08:00:00Z' })], opts).next_set, 1, 'yesterday')
  // custom values changed / another source: not this progress
  assert.equal(mergePendingProgress(null, [pend(1, true, { target: { sets: 2, reps: 5 } })], opts).next_set, 1)
  assert.equal(mergePendingProgress(null, [pend(1, true, { source: 'custom' })], opts).next_set, 1)
})

test('the session spec survives a refresh (localStorage) and is validated', () => {
  const st = memStorage()
  writeSessionSpec(st, { source: 'plan', target: T, set_number: 2, group_id: 'g1' })
  assert.deepEqual(readSessionSpec(st), { source: 'plan', target: T, set_number: 2, group_id: 'g1' })
  writeSessionSpec(st, { source: 'plan', target: T, set_number: 4, group_id: 'g1' })
  assert.equal(readSessionSpec(st), null, 'set 4 of 3')
  writeSessionSpec(st, { source: 'challenge' })
  assert.equal(readSessionSpec(st).source, 'challenge')
})

// ── custom sets & reps ───────────────────────────────────────────────────────────────────
test('custom: sets 1–5, reps 5–50, rest = the mode default', () => {
  assert.deepEqual(validateCustom({ sets: 2, reps: 5 }), [])
  assert.ok(validateCustom({ sets: 0, reps: 10 }).length)
  assert.ok(validateCustom({ sets: 6, reps: 10 }).length)
  assert.ok(validateCustom({ sets: 3, reps: 4 }).length)
  assert.ok(validateCustom({ sets: 3, reps: 51 }).length)
  assert.deepEqual(customTarget('gym', 3, 10), { sets: 3, reps: 10, rest_s: 90 })
  assert.deepEqual(customTarget('athlete', 2, 5), { sets: 2, reps: 5, rest_s: 60 })
})

// ── record / outcome / labels ───────────────────────────────────────────────────────────
function setRecord({ reached, valid, activeS, spec }) {
  const reps = Array.from({ length: valid }, (_, i) => ({ rep_number: i + 1, valid: true, accuracy_score: 90, duration_ms: 1200, key_metric: 95, side: 'body', errors_detail: [] }))
  const start = new Date('2026-10-16T08:00:00Z')
  return buildSessionRecord({ clientSessionId: newClientSessionId(), startedAt: start, endedAt: new Date(start.getTime() + activeS * 1000),
    activeMs: activeS * 1000, mode: 'gym', exerciseType: 'squat', summary: { reps, errorCounts: {}, mismatchEpisodes: [], movingShare: 0.8, outOfFrameShare: 0 },
    sessionStartPerf: 0, injury: null, sets: setRecordFields(spec, reached) })
}

test('an 8-rep set reached in under 15 s is completed; not reached and short stays too_short', () => {
  const spec = { source: 'plan', target: { sets: 3, reps: 8, rest_s: 90 }, set_number: 1, group_id: 'g1' }
  const ok = setRecord({ reached: true, valid: 8, activeS: 13, spec })
  assert.equal(ok.outcome, 'completed')
  assert.deepEqual([ok.source, ok.set_number, ok.target_reached, ok.group_id], ['plan', 1, true, 'g1'])
  assert.equal(setRecord({ reached: false, valid: 6, activeS: 13, spec }).outcome, 'too_short')
  // the 60-s challenge has no set fields
  assert.deepEqual(setRecordFields({ source: 'challenge' }, false), { target: null, source: 'challenge', set_number: null, target_reached: null, group_id: null })
})

test('History label and summary card', () => {
  const r = { target: T, set_number: 2, source: 'plan', target_reached: true }
  assert.equal(setLabel(r), 'Set 2 of 3 · Plan')
  assert.equal(setLabel({ ...r, source: 'custom' }), 'Set 2 of 3 · Custom')
  assert.equal(setLabel({ source: 'challenge' }), null)
  assert.deepEqual(setSummary({ ...r, set_number: 1 }), { kind: 'next', title: 'Set 1 of 3 done', detail: 'Next: Set 2 (rest 90 s recommended)', nextSet: 2 })
  assert.equal(setSummary({ ...r, set_number: 3 }).title, 'All 3 sets done 🎉 – exercise complete for today')
  assert.equal(setSummary({ ...r, target_reached: false }).nextSet, 2, 'early End repeats Set 2')
})

// ── My Plan ──────────────────────────────────────────────────────────────────────────────
test('My Plan: done when the LAST plan set is reached ("2 / 3 sets" before); custom never counts', () => {
  const PREFS = { fitness_level: 'beginner', workout_goal: 'strength', days_per_week: 3 }
  const WEEK = ['2026-10-11', '2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16', '2026-10-17']
  const row = (cid, n, reached, source = 'plan') => ({ client_session_id: cid, exercise_type: 'dumbbell_bicep_curl', started_at: `2026-10-12T0${n}:00:00Z`,
    timezone: 'UTC', status: 'completed', reps_valid: 8, accuracy_avg: 90, duration_seconds: 40, source, set_number: n, target_reached: reached, target: { sets: 3, reps: 8, rest_s: 90 } })
  let map = buildCompletionMap([row('a', 1, true), row('b', 2, true)], { mode: 'gym', prefs: PREFS, weekDates: WEEK })
  const e = map['2026-10-12'].dumbbell_bicep_curl
  assert.deepEqual([e.status, e.sets_done, e.sets_total], ['partial', 2, 3])
  map = buildCompletionMap([row('a', 1, true), row('b', 2, true), row('c', 3, true)], { mode: 'gym', prefs: PREFS, weekDates: WEEK })
  assert.equal(map['2026-10-12'].dumbbell_bicep_curl.status, 'full')
  map = buildCompletionMap([row('x', 1, true, 'custom'), row('y', 2, true, 'custom'), row('z', 3, true, 'custom')], { mode: 'gym', prefs: PREFS, weekDates: WEEK })
  assert.equal(map['2026-10-12'], undefined, 'custom sets never count toward the plan')
})

// ── modes ────────────────────────────────────────────────────────────────────────────────
test('Gym never offers the 60-s option (a stored choice is ignored); Athlete: 60-s card directly above custom', () => {
  assert.deepEqual(setupChoices({ mode: 'gym', hasPlan: true, choice: null }), { options: ['plan', 'custom'], active: 'plan' })
  assert.equal(setupChoices({ mode: 'gym', hasPlan: true, choice: 'challenge' }).active, 'plan')
  assert.deepEqual(setupChoices({ mode: 'gym', hasPlan: false, choice: null }), { options: ['custom'], active: 'custom' })
  assert.deepEqual(setupChoices({ mode: 'athlete', hasPlan: true, choice: null }), { options: ['plan', 'challenge', 'custom'], active: 'plan' })
  assert.equal(setupChoices({ mode: 'athlete', hasPlan: false, choice: null }).active, 'custom', 'not in the plan today: custom')
  assert.equal(setupChoices({ mode: 'athlete', hasPlan: false, choice: 'plan' }).active, 'custom')
  assert.equal(setupChoices({ mode: 'athlete', hasPlan: true, choice: 'challenge' }).active, 'challenge')
})

test('new Athlete volumes (Gym unchanged)', () => {
  assert.deepEqual(ATHLETE_WEEK_VOLUMES.beginner.map((v) => v.label), ['3 × 10', '3 × 12', '4 × 12', '4 × 15'])
  assert.deepEqual(ATHLETE_WEEK_VOLUMES.intermediate.map((v) => v.label), ['3 × 15', '4 × 15', '4 × 20', '5 × 20'])
  assert.deepEqual(ATHLETE_WEEK_VOLUMES.advanced.map((v) => v.label), ['4 × 20', '4 × 25', '5 × 25', '5 × 30'])
  assert.deepEqual(REST_SECONDS.athlete, { beginner: 60, intermediate: 45, advanced: 30 })
  assert.deepEqual(GYM_WEEK_VOLUMES.beginner.map((v) => v.label), ['3 × 8', '3 × 10', '4 × 10', '4 × 12'])
})
