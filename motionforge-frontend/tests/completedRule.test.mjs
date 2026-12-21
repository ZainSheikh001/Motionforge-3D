// D-3: the frontend's completed rule matches the backend's status_of() (incl. a reached set < 20 s).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isCompleted } from '../src/utils/sessionRecord.js'

const set = (o) => ({ outcome: 'completed', active_seconds: 12, reps_valid: 8, target: { sets: 3, reps: 8 }, set_number: 1, target_reached: true, ...o })

test('a reached set counts even under 20 s (as on the server)', () => {
  assert.equal(isCompleted(set()), true)
})
test('not reached, fewer than 5 reps, or another outcome → incomplete', () => {
  assert.equal(isCompleted(set({ target_reached: false })), false)
  assert.equal(isCompleted(set({ reps_valid: 4, target: { sets: 2, reps: 4 } })), false)
  assert.equal(isCompleted(set({ reps_valid: 6 })), false)          // target 8, only 6 valid
  assert.equal(isCompleted(set({ outcome: 'needs_work' })), false)
  assert.equal(isCompleted(set({ set_number: null })), false)
})
test('the base rule is unchanged', () => {
  assert.equal(isCompleted({ outcome: 'completed', active_seconds: 20, reps_valid: 1 }), true)
  assert.equal(isCompleted({ outcome: 'completed', active_seconds: 19, reps_valid: 3 }), false)
  assert.equal(isCompleted({ active_seconds: 30, reps_valid: 3 }), true)
})
