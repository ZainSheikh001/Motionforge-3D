// Injury load rules B2 (2026-12-05), simple Joint Health (2026-12-09): automatic, today-only load changes by the worst
// SCORE level of the joints an exercise loads (utils/injuryLoadRules.js), plan completion with the device notes, and the
// Workout Setup wiring. The Start check-in's answer matrix: tests/jointHealthSimple.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  todayLoad, worstRegion, mediumTarget, lighterTarget, customReason, movedTo, withMoved,
  addLock, lockFor, lockScores, addSwap, swapOf, prune, emptyNotes, addDays,
} from '../src/utils/injuryLoadRules.js'
import { buildCompletionMap } from '../src/utils/planCompletion.js'
import { getTodayScheduleFromLocalPlan } from '../src/utils/workoutPlanGenerator.js'

const TODAY = '2026-12-07'
const T = { sets: 3, reps: 10, rest_s: 90 }
const R = (knee, spine = null, extra = {}) => ({ knee: { level: knee, ...extra }, spine: { level: spine }, shoulder: { level: null } })
const load = (o) => todayLoad({ exercise: 'squat', target: T, today: TODAY, ...o })

test('the worst level among the regions the exercise loads decides; other exercises are unchanged', () => {
  assert.deepEqual(worstRegion('squat', R('Medium', 'High')), { level: 'High', region: 'spine' })
  assert.deepEqual(worstRegion('dumbbell_bicep_curl', R('High', null)), { level: null, region: null })   // curl: shoulder / elbow + back, not the knee
  assert.deepEqual(worstRegion('dumbbell_bicep_curl', R('High', 'Medium')), { level: 'Medium', region: 'spine' })
  assert.equal(todayLoad({ exercise: 'dumbbell_bicep_curl', target: T, regions: R('High'), today: TODAY }).action, 'normal')
})

test('Low / no data: normal', () => {
  for (const regions of [R('Low'), R(null), {}]) {
    const l = load({ regions })
    assert.equal(l.action, 'normal')
    assert.deepEqual(l.target, T)
    assert.equal(l.reason, null)
  }
})

test('Medium: same sets, −2 reps (min 5), with the reason line', () => {
  const l = load({ regions: R('Medium') })
  assert.equal(l.action, 'medium')
  assert.deepEqual(l.target, { sets: 3, reps: 8, rest_s: 90 })
  assert.equal(l.reason, 'Knee is Medium: 3 × 8 today instead of 3 × 10')
  assert.equal(mediumTarget({ sets: 3, reps: 6 }).reps, 5)
  assert.equal(mediumTarget({ sets: 3, reps: 5 }).reps, 5)
  assert.equal(load({ target: { sets: 2, reps: 5, rest_s: 90 }, regions: R('Medium') }).reason, 'Knee is Medium: no increases today')
})

test('High: paused (no target) until the Start check-in makes it lighter; "Track it as" min 2 × 5', () => {
  const l = load({ regions: R('High') })
  assert.deepEqual([l.action, l.target, l.ask], ['paused', null, ['knee']])
  assert.equal(l.reason, 'Knee is High: paused until the score drops below High')
  assert.deepEqual(load({ regions: R('High'), answers: { knee: 'Medium' } }).target, { sets: 3, reps: 8, rest_s: 90 })
  assert.deepEqual(lighterTarget({ sets: 2, reps: 6 }), { sets: 2, reps: 5 })                // min 2 × 5
  assert.deepEqual(lighterTarget({ sets: 2, reps: 4 }), { sets: 2, reps: 4 })                // never raised
})

test('no double cut: an approved Coach −1 set already in the target counts as the High set cut', () => {
  const withCut = { sets: 2, reps: 10, rest_s: 90 }                                         // 3 × 10 with the approved −1 set
  assert.deepEqual(lighterTarget(withCut, -1), { sets: 2, reps: 8, rest_s: 90 })
  assert.deepEqual(lighterTarget({ sets: 4, reps: 10 }, -1), { sets: 4, reps: 8 })          // the larger cut (the Coach's) wins
  assert.deepEqual(lighterTarget({ sets: 4, reps: 10 }, 0), { sets: 3, reps: 8 })
})

test('locked for the day once the first set started — while the score levels stay the ones it was made with', () => {
  const lock = { target: { sets: 3, reps: 8, rest_s: 90 }, level: 'Medium', region: 'knee', action: 'medium', reason: 'Knee is Medium: 3 × 8 today instead of 3 × 10', scores: lockScores('squat', R('High')) }
  const l = load({ regions: R('High'), lock })
  assert.equal(l.action, 'locked')
  assert.deepEqual(l.target, lock.target)
  assert.equal(l.reason, lock.reason)
  assert.equal(load({ regions: R('Medium'), lock }).action, 'medium')                       // the score moved: the lock goes
  let n = addLock(emptyNotes(), TODAY, 'squat', lock)
  n = addLock(n, TODAY, 'squat', { target: { sets: 1, reps: 1 } })                       // locked once
  assert.deepEqual(lockFor(n, TODAY, 'squat'), lock)
  assert.equal(lockFor(n, addDays(TODAY, 1), 'squat'), null)                               // today only
})

test('custom / 60-s targets are not adjusted; the reason line says so', () => {
  assert.equal(customReason(load({ regions: R('Medium') })), 'Knee is Medium: your custom target isn\'t changed, so keep it lighter today')
  assert.equal(customReason(load({ regions: R('Low') })), null)
})

test('exercises moved by an older app version still show on their day (read only; nothing is moved any more)', () => {
  const n = { ...emptyNotes(), moved: [{ exercise: 'squat', from: TODAY, to: '2026-12-08' }] }
  assert.deepEqual(movedTo(n, '2026-12-08'), ['squat'])
  const rest = { isRest: true, exercises: [], volume: { sets: 3, reps: 8 } }
  const moved = withMoved(rest, ['squat'], { squat: 'Squat' })
  assert.equal(moved.isRest, false)
  assert.deepEqual(moved.exercises.map((e) => [e.key, e.moved]), [['squat', true]])
  const day = { isRest: false, exercises: [{ key: 'squat' }], volume: {} }
  assert.equal(withMoved(day, ['squat']).exercises.length, 1)                               // already planned: not twice
})

test('notes are pruned after 14 days', () => {
  let n = { ...emptyNotes(), moved: [{ exercise: 'squat', from: '2026-11-01', to: '2026-11-02' }] }
  n = addSwap(n, 'g1', { from: 'squat', to: 'dumbbell_bicep_curl', date: '2026-11-01' })
  n = addLock(n, '2026-11-01', 'squat', { target: T })
  assert.deepEqual(prune(n, TODAY), emptyNotes())
})

// plan completion: a safer version counts for the exercise it replaced; a moved exercise counts on its new day
const prefs = { fitness_level: 'beginner', workout_goal: 'strength', days_per_week: 3 }
const weekDates = Array.from({ length: 7 }, (_, i) => addDays('2026-12-06', i))          // Sun 6 … Sat 12 Dec
const row = (ex, date, o = {}) => ({ client_session_id: `${ex}-${date}-${o.set_number ?? 1}`, exercise_type: ex, started_at: `${date}T13:00:00Z`,
  timezone: 'Asia/Karachi', status: 'completed', reps_valid: 8, accuracy_avg: 90, duration_seconds: 120, source: 'plan',
  target: { sets: 2, reps: 8 }, set_number: 1, target_reached: true, group_id: `g-${ex}-${date}`, ...o })

test('plan completion: a "safer version" session counts for the planned exercise it replaced', () => {
  const mon = getTodayScheduleFromLocalPlan('gym', prefs, 1)
  const planned = mon.exercises[0].key
  const sub = mon.exercises.some((e) => e.key === 'dumbbell_side_bend') ? 'dumbbell_bicep_curl' : 'dumbbell_side_bend'
  const rows = [row(sub, '2026-12-07'), row(sub, '2026-12-07', { set_number: 2, client_session_id: 'x2' })].map((r) => ({ ...r, group_id: 'g-swap' }))
  const notes = addSwap(emptyNotes(), 'g-swap', { from: planned, to: sub, date: '2026-12-07' })
  const without = buildCompletionMap(rows, { mode: 'gym', prefs, weekDates })
  assert.equal(without['2026-12-07']?.[planned], undefined)
  const withSwap = buildCompletionMap(rows, { mode: 'gym', prefs, weekDates, notes })
  assert.equal(withSwap['2026-12-07'][planned].status, 'full')                              // 2 of 2 (the lighter target)
})

test('plan completion: an exercise moved to a rest day counts there', () => {
  assert.equal(getTodayScheduleFromLocalPlan('gym', prefs, 2).isRest, true)                // Tuesday is a rest day (3 days a week)
  const rows = [row('squat', '2026-12-08'), row('squat', '2026-12-08', { set_number: 2, client_session_id: 'sq2' })]
  assert.equal(buildCompletionMap(rows, { mode: 'gym', prefs, weekDates })['2026-12-08'], undefined)
  const notes = { ...emptyNotes(), moved: [{ exercise: 'squat', from: '2026-12-07', to: '2026-12-08' }] }
  assert.equal(buildCompletionMap(rows, { mode: 'gym', prefs, weekDates, notes })['2026-12-08'].squat.status, 'full')
  assert.equal(swapOf(notes, 'nope'), null)
})

test('Workout Setup wiring: reason line, Start check-in for loaded joints at Medium / High, lock + swap saved when a plan set starts', () => {
  const setup = readFileSync(new URL('../src/pages/workout/WorkoutSetupPage.jsx', import.meta.url), 'utf8')
  assert.match(setup, /data-testid="setup-load-reason"/)
  assert.match(setup, /const askNow = isEnabled\('injury'\) && load\.action !== 'locked' && load\.action !== 'swap' \? load\.ask \?\? \[\] : \[\]/)
  assert.match(setup, /if \(askFirst\('start'\)\) return/)
  assert.match(setup, /<StartCheckin regions=\{startAsk\.joints\} levels=\{.*?\} onDone=\{onCheckinDone\} \/>/)
  assert.match(setup, /let n = addLock\(loadNotes, today, selected, \{ target,/)
  assert.match(setup, /scores: lockScores\(selected, injuryGate\.regions, todaysAnswers\), answers: todaysAnswers \}\)/)
  assert.match(setup, /if \(activeSwap\) n = addSwap\(n, groupId, \{ from: activeSwap\.from, to: activeSwap\.to, date: today \}\)/)
  assert.match(setup, /title=\{activeSwap \? 'Safer version' : "Today's plan"\}/)
  assert.doesNotMatch(setup, /addMove|canMove|skipToday|PAIN_SKIP/)
  const gate = readFileSync(new URL('../src/hooks/useInjuryGate.jsx', import.meta.url), 'utf8')
  assert.match(gate, /Track it as \{exerciseWord\(e\)\}/)
  assert.match(gate, /const alternatives = on \? safeAlternatives\(paused\) : \[\]/)       // decision 5: not loading the paused region
  const plan = readFileSync(new URL('../src/hooks/usePlanCompletion.js', import.meta.url), 'utf8')
  assert.match(plan, /notes: readLoadNotes\(\)/)
})
