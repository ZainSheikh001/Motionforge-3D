// D-9: the plan follows the saved profile; the local prefs copy is only an offline fallback.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getLocalWorkoutPrefs, prefsFromProfile } from '../src/utils/workoutPlanGenerator.js'

const store = (o) => { globalThis.localStorage = { getItem: (k) => (k in o ? JSON.stringify(o[k]) : null), setItem() {}, removeItem() {} } }

test('the saved profile wins over an older local copy', () => {
  store({ motionforge_profile: { fitness_level: 'beginner', workout_goal: 'weight', days_per_week: 5 },
    motionforge_workout_prefs: { fitness_level: 'intermediate', workout_goal: 'strength', days_per_week: 4 } })
  assert.deepEqual(getLocalWorkoutPrefs(), { fitness_level: 'beginner', workout_goal: 'weight', days_per_week: 5 })
})

test('new browser: profile cached from the server, no local prefs', () => {
  store({ motionforge_profile: { fitness_level: 'advanced', workout_goal: 'stamina', days_per_week: '3' } })
  assert.deepEqual(getLocalWorkoutPrefs(), { fitness_level: 'advanced', workout_goal: 'stamina', days_per_week: 3 })
})

test('offline fallback: only the local copy', () => {
  store({ motionforge_workout_prefs: { fitness_level: 'beginner', workout_goal: 'muscle', days_per_week: 4 } })
  assert.equal(getLocalWorkoutPrefs().workout_goal, 'muscle')
  store({})
  assert.equal(getLocalWorkoutPrefs(), null)
})

test('prefsFromProfile needs a goal and days', () => {
  assert.equal(prefsFromProfile(null), null)
  assert.equal(prefsFromProfile({ fitness_level: 'beginner' }), null)
})
