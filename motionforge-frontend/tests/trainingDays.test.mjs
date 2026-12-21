// Training days (2026-12-09): the user ticks 1–6 workout days from the 7 weekdays; the plan rotates over them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  validTrainingDays, trainingDaysOf, trainingDaysText, rotationIndex, getTodayScheduleFromLocalPlan, prefsFromProfile,
} from '../src/utils/workoutPlanGenerator.js'
import { TRAINING_DAYS } from '../src/utils/constants.js'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const prefs = (o) => ({ fitness_level: 'intermediate', workout_goal: 'strength', ...o })

test('valid choices: 1–6 different weekdays; 0 or 7 days, repeats and non-weekdays are rejected', () => {
  assert.deepEqual(validTrainingDays([5, 1, 3]), [1, 3, 5])
  assert.deepEqual(validTrainingDays([0]), [0])
  assert.equal(validTrainingDays([]), null)
  assert.equal(validTrainingDays([0, 1, 2, 3, 4, 5, 6]), null)
  assert.equal(validTrainingDays([1, 1]), null)
  assert.equal(validTrainingDays([7]), null)
  assert.equal(validTrainingDays('1,3'), null)
  assert.deepEqual([TRAINING_DAYS.MIN, TRAINING_DAYS.MAX], [1, 6])
})

test('older profiles without a choice keep their fixed days (3 → Mon · Wed · Fri, 4 → Mon · Tue · Thu · Fri, 5 → Mon–Fri)', () => {
  assert.deepEqual(trainingDaysOf(prefs({ days_per_week: 3 })), [1, 3, 5])
  assert.deepEqual(trainingDaysOf(prefs({ days_per_week: 4 })), [1, 2, 4, 5])
  assert.deepEqual(trainingDaysOf(prefs({ days_per_week: 5 })), [1, 2, 3, 4, 5])
  assert.deepEqual(trainingDaysOf(null), [1, 2, 4, 5])
  assert.deepEqual(trainingDaysOf(prefs({ days_per_week: 2, training_days: [2, 6] })), [2, 6])
})

test('the plan follows the chosen days: rest on the others, rotation Monday first (Sunday is the last day)', () => {
  const p = prefs({ days_per_week: 3, training_days: [0, 2, 6] })     // Sun, Tue, Sat
  const day = (d) => getTodayScheduleFromLocalPlan('gym', p, d)
  assert.equal(day(1).isRest, true) && assert.equal(day(3).isRest, true)
  assert.equal(day(2).dayName, 'Upper body')        // 1st workout day of the week
  assert.equal(day(6).dayName, 'Lower body & core') // 2nd
  assert.equal(day(0).dayName, 'Upper body')        // 3rd (Sunday, last)
  assert.equal(rotationIndex([0, 2, 6], 0), 2)
  assert.equal(trainingDaysText([0, 2, 6]), 'Tue · Sat · Sun')
})

test('the old fixed days give the same plan as before (no Sunday in them)', () => {
  const p = prefs({ days_per_week: 4 })
  assert.deepEqual([1, 2, 4, 5].map((d) => getTodayScheduleFromLocalPlan('gym', p, d).dayName), ['Upper body', 'Lower body & core', 'Upper body', 'Lower body & core'])
  assert.equal(getTodayScheduleFromLocalPlan('gym', p, 0).isRest, true)
})

test('the profile carries the choice (workout_plan.training_days) into the plan inputs', () => {
  const pr = prefsFromProfile({ workout_goal: 'strength', days_per_week: 2, fitness_level: 'beginner', workout_plan: { training_days: [3, 6] } })
  assert.deepEqual(pr.training_days, [3, 6])
  assert.equal(prefsFromProfile({ workout_goal: 'strength', days_per_week: 4, workout_plan: null }).training_days, undefined)
})

test('Preferences shows a 7-day picker (no 3 / 4 / 5 buttons) and sends the days; Settings shows them with Change', () => {
  const page = read('src/pages/onboarding/PreferencesPage.jsx')
  assert.match(page, /<DayPicker /)
  assert.doesNotMatch(page, /label="Days Available Per Week"/)
  assert.match(page, /saveWorkoutPreferences\(fitnessLevel, workoutGoal, trainingDays\.length, trainingDays\)/)
  assert.match(read('src/pages/settings/SettingsPage.jsx'), /to="\/onboarding\/preferences"/)
})
