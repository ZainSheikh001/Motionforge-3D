// Checkpoint 6b (frontend): weekly levels in the plan (sets per level, only when active), the weekly-review labels.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { LEVELS, applyLevel, levelSets, levelText, levelName, OUTCOME, WHY } from '../src/utils/coach/levels.js'
import { readLevel } from '../src/utils/coach/planOverlay.js'
import { exerciseVolume, planVolume } from '../src/utils/workoutPlanGenerator.js'

function mem(init = {}) { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) } }

test('levels mirror the backend (design choices): sessions and sets', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(LEVELS).map(([k, v]) => [k, [v.sessions, v.sets]])), { start: [3, [2, 2]], build: [4, [3, 3]], strong: [5, [3, 4]] })
  assert.equal(levelSets('start', 4), 2) && assert.equal(levelSets('strong', 5), 4) && assert.equal(levelSets('strong', 2), 3)
  assert.equal(levelText('build'), 'Build · 3 sets per exercise') && assert.equal(levelText('strong'), 'Strong · 3–4 sets per exercise')
  assert.equal(levelName(1), 'Start') && assert.equal(levelName(3), 'Strong')
  assert.deepEqual(Object.keys(OUTCOME), ['reduce', 'simplify', 'calories', 'progress', 'keep'])
  assert.deepEqual(WHY.map(([k]) => k), ['time', 'tired', 'pain', 'motivation', 'other'])
})

test('the level changes only the sets; reps and rest stay the plan\'s', () => {
  const v = planVolume('gym', 'intermediate', 3)                               // 4 × 15
  const s = applyLevel(v, 'start')
  assert.deepEqual([s.sets, s.reps, s.rest_s, s.label], [2, v.reps, v.rest_s, `2 × ${v.reps}`])
  assert.equal(applyLevel(v, null), v)
  assert.equal(exerciseVolume('gym', 'intermediate', 'squat', 3, {}, 'build').sets, 3)
  assert.equal(exerciseVolume('gym', 'intermediate', 'squat', 3, {}, null).sets, v.sets)      // no level → unchanged
})

test('the level is read only when levels are active, for the signed-in user', () => {
  const st = mem({ motionforge_user: JSON.stringify({ id: 'u1' }), 'mf_preferences:u1': JSON.stringify({ levels_active: true, level: 'build' }) })
  assert.equal(readLevel(st), 'build')
  st.setItem('mf_preferences:u1', JSON.stringify({ levels_active: false, level: 'build' }))
  assert.equal(readLevel(st), null)                                             // layer off / self-directed: plan unchanged
  st.setItem('motionforge_user', JSON.stringify({ id: 'u2' }))
  assert.equal(readLevel(st), null)
  assert.equal(readLevel(null), null)
})
