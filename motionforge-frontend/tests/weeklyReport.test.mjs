// The deep weekly report (2026-12-09): view helpers (the backend decides), weigh-ins, and the "+1 set" for every exercise.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { workoutLine, workoutTone, planLine, foodLine, burnLine, weightText, summaryTiles, tipText } from '../src/utils/weeklyReport.js'
import { parseKg, lastBefore, needsConfirm, showReminder } from '../src/utils/weightLog.js'
import { exerciseVolume } from '../src/utils/workoutPlanGenerator.js'
import { WEIGHT_LOG } from '../src/utils/constants.js'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const day = (o) => ({ kind: 'training', status: 'done', done_reps: 108, planned_reps: 108, plan: [], extra: false, burned: 42, planned_burn: 39, ...o })

test('day lines: done / partly / missed (amber) / rest / extra workout / paused', () => {
  assert.equal(workoutLine(day()), 'Done · 108 / 108 reps')
  assert.equal(workoutTone(day()), 'good')
  assert.equal(workoutLine(day({ status: 'missed', done_reps: 0, planned_reps: 72 })), 'Missed · 0 / 72 reps')
  assert.equal(workoutTone(day({ status: 'missed' })), 'warn')
  assert.equal(workoutTone(day({ status: 'partial' })), 'warn')
  assert.equal(workoutLine({ kind: 'rest', extra: false }), 'Rest day')
  assert.equal(workoutTone({ kind: 'rest', extra: false }), 'muted')
  assert.equal(workoutLine({ kind: 'rest', extra: true, extra_text: 'Squat 12 reps' }), 'Extra workout · Squat 12 reps')
  assert.equal(workoutLine(day({ status: 'paused' })), 'Paused')
  assert.equal(burnLine(day()), '42 / 39 kcal')
})

test('plan line groups sets × reps and marks paused exercises', () => {
  const d = day({ plan: [
    { name: 'Squat', sets: 3, reps: 12, status: 'paused' },
    { name: 'Side Bend', sets: 3, reps: 12, status: 'planned' }] })
  assert.equal(planLine(d), 'Squat paused · 3 sets × 12 · Side Bend')
})

test('food: on target green, over / under amber, not logged grey, nothing without targets', () => {
  assert.deepEqual(foodLine({ food: 'on', eaten: 1823, target: 1824 }), { text: '1,823 / 1,824 kcal', tone: 'good', label: 'On target' })
  assert.equal(foodLine({ food: 'over', eaten: 2161, target: 1824 }).tone, 'warn')
  assert.deepEqual(foodLine({ food: 'not_logged' }), { text: 'Not logged', tone: 'muted' })
  assert.equal(foodLine({ food: null }), null)
  assert.equal(weightText(null), '–')
  assert.equal(weightText(82.4), '82.4 kg')
})

test('summary tiles: food only with targets, weight for nutrition users, stats for Workout-only athletes', () => {
  const totals = { adherence: 87, done_reps: 312, planned_reps: 360, burn: 88, burned: 121, planned_burn: 138, food_on: 3,
    food_logged: 6, targets_on: true, weigh_ins: 3, avg_kg: 82.37, delta_kg: -0.13 }
  const wn = summaryTiles({ nutrition: true, totals })
  assert.deepEqual(wn.map((t) => t.key), ['food', 'burn', 'adherence', 'weight'])
  assert.equal(wn[0].value, '3 / 6')
  assert.match(wn[3].sub, /3 weigh-ins · −0\.1 kg vs last week/)
  const wo = summaryTiles({ nutrition: false, totals: { ...totals, targets_on: false, weigh_ins: 0, stats: { label: '60-s challenge', this: 35, prev: 34, pct: 3 } } })
  assert.deepEqual(wo.map((t) => t.key), ['burn', 'adherence', 'stats'])
  assert.ok(tipText('log_everything').startsWith('Log every meal'))
})

test('weigh-ins: 25–350 kg, "Is this right?" past 2 kg from the last log, Mon / Wed / Fri morning reminder', () => {
  assert.equal(parseKg('82.44'), 82.4)
  assert.equal(parseKg('24'), null)
  assert.equal(parseKg('351'), null)
  const logs = [{ date: '2026-12-04', kg: 80 }, { date: '2026-12-07', kg: 80.5 }, { date: '2026-12-09', kg: 81 }]
  assert.deepEqual(lastBefore(logs, '2026-12-09'), { date: '2026-12-07', kg: 80.5 })
  assert.equal(needsConfirm(82.5, { kg: 80.5 }), false)
  assert.equal(needsConfirm(82.6, { kg: 80.5 }), true)
  assert.equal(needsConfirm(78.4, { kg: 80.5 }), true)
  assert.equal(needsConfirm(90, null), false)
  assert.deepEqual(WEIGHT_LOG.WEIGH_IN_DAYS, [1, 3, 5])
  const at = (d, h) => new Date(2026, 11, d, h)                     // Dec 2026: 7 Mon, 8 Tue, 9 Wed, 11 Fri
  assert.equal(showReminder(at(7, 7), false), true)
  assert.equal(showReminder(at(9, 11), false), true)
  assert.equal(showReminder(at(11, 13), false), false)              // afternoon
  assert.equal(showReminder(at(8, 7), false), false)                // Tuesday
  assert.equal(showReminder(at(7, 7), true), false)                 // already logged today
})

test('an accepted "+1 set" (exercise _all) applies to every plan exercise, within 2–5 sets', () => {
  const v = exerciseVolume('gym', 'intermediate', 'squat', 1, { _all: { sets: 1, reps: 0 } }, null)
  assert.equal(v.sets, 4)
  assert.equal(exerciseVolume('gym', 'intermediate', 'pushup', 1, { _all: { sets: 1, reps: 0 } }, null).sets, 4)
  assert.equal(exerciseVolume('gym', 'intermediate', 'pushup', 4, { _all: { sets: 1, reps: 0 } }, null).sets, 5)   // 5 × 12 stays at 5
  assert.equal(exerciseVolume('gym', 'intermediate', 'squat', 1, { squat: { sets: 1, reps: 0 }, _all: { sets: -1, reps: 0 } }, null).sets, 3)
})

test('My Plan shows the report inside an error boundary; the Dashboard has the weight card for everyone', () => {
  const plan = read('src/pages/onboarding/WorkoutPlanPage.jsx')
  assert.match(plan, /<ErrorBoundary[^>]*>\s*<PlanWeeklyReport/)
  const dash = read('src/pages/dashboard/DashboardPage.jsx')
  assert.match(dash, /isEnabled\('journey'\) && <LogWeightCard \/>/)
  assert.match(read('src/pages/journey/JourneyPage.jsx'), /<LogWeightCard \/>/)
  assert.match(read('src/components/weight/LogWeightCard.jsx'), /Weigh-in day - log your weight before breakfast/)
  assert.match(read('src/components/weight/LogWeightCard.jsx'), /Is this right\?/)
})

test('My Plan day / week lines show the volume WITH Coach changes (an accepted +1 set)', async () => {
  const { dayVolumeText } = await import('../src/utils/workoutPlanGenerator.js')
  const all = { _all: { sets: 1, reps: 0 } }
  const vols = ['dumbbell_bicep_curl', 'dumbbell_shoulder_press', 'pushup'].map((k) => exerciseVolume('gym', 'intermediate', k, 1, all, null))
  assert.deepEqual(dayVolumeText(vols), { text: '4 sets × 12 reps · rest 90 s', label: '4 × 12', coach: true })
  const plain = ['squat', 'dumbbell_side_bend'].map((k) => exerciseVolume('gym', 'intermediate', k, 1, {}, null))
  assert.deepEqual(dayVolumeText(plain), { text: '3 sets × 12 reps · rest 90 s', label: '3 × 12', coach: false })
  const mixed = [exerciseVolume('gym', 'intermediate', 'squat', 1, { squat: { sets: 1, reps: 0 } }, null), plain[1]]
  assert.equal(dayVolumeText(mixed).text, '3–4 sets × 12 reps · rest 90 s')
  assert.match(read('src/pages/onboarding/WorkoutPlanPage.jsx'), /dayVolumeText\(exercises\.map\(\(ex\) => exVol\(ex\.key\)\), volume\)/)
})

test('report history: 4 week slots per month, latest marked, upcoming weeks empty; past answers; month tiles', async () => {
  const { historyRows, pastAnswerText, monthTiles, answerLabel } = await import('../src/utils/weeklyReport.js')
  const index = {
    latest: 5,
    weeks: [1, 2, 3, 4, 5].map((n) => ({ n, month: Math.ceil(n / 4), week: ((n - 1) % 4) + 1, start: `2026-11-${String(2 + 7 * (n - 1)).padStart(2, '0')}`, verdict: null })),
    months: [{ n: 1, complete: true, weeks_done: 4 }, { n: 2, complete: false, weeks_done: 1 }],
  }
  const rows = historyRows(index)
  assert.equal(rows.length, 2)
  assert.deepEqual(rows[0].weeks.map((w) => w.n), [1, 2, 3, 4])
  assert.equal(rows[0].monthLabel, 'Month 1 report')
  assert.equal(rows[1].weeks[0].latest, true)
  assert.deepEqual(rows[1].weeks.slice(1).map((w) => w.upcoming), [true, true, true])
  assert.equal(rows[1].monthLabel, 'Month 2 so far')
  assert.equal(pastAnswerText({ past: false }), null)
  assert.equal(pastAnswerText({ past: true, decision: 'accepted' }), 'You accepted this suggestion.')
  assert.match(pastAnswerText({ past: true, rebuilt: true }), /rebuilt from your saved data/)
  const tiles = monthTiles({ nutrition: true, totals: { adherence: 96, done_reps: 1380, planned_reps: 1440, days_done: 16, days_planned: 16,
    targets_on: true, food_on: 24, food_logged: 24, start_kg: 78.17, end_kg: 78.0, delta_kg: -0.17, rate_pct: -0.07 } })
  assert.deepEqual(tiles.map((t) => t.key), ['adherence', 'days', 'food', 'weight'])
  assert.equal(tiles[3].value, '78.2 → 78.0 kg')
  assert.equal(tiles[3].sub, '−0.17 kg · −0.07% a week')
  assert.equal(answerLabel(undefined), 'Not answered')
})

test('accepted text: sets and calories together (far behind), or one part', async () => {
  const { acceptedText } = await import('../src/utils/weeklyReport.js')
  const sets = { field: 'sets', exercise: '_all', delta: 1, from_value: 3, to_value: 4 }
  const kcal = { field: 'kcal', exercise: '_kcal', delta: -100, from_value: 2174, to_value: 2074 }
  assert.equal(acceptedText({ change: sets, changes: [sets, kcal] }), 'Accepted: your plan is updated from today (4 sets) and your calorie target is now 2,074 kcal.')
  assert.equal(acceptedText({ change: kcal, changes: [kcal] }), 'Accepted: your calorie target is now 2,074 kcal.')
  assert.equal(acceptedText({ change: sets }), 'Accepted: your plan is updated from today. Check My Plan.')
})
