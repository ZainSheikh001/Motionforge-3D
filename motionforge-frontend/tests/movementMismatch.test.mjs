import { test } from 'node:test'
import assert from 'node:assert/strict'
import { simulate } from '../scripts/lib/exerciseSim.mjs'
import { createMovementValidator } from '../src/utils/movementValidator.js'
import { createMismatchDetector } from '../src/utils/movementMismatch.js'
import { SELECTABLE_EXERCISES } from '../src/utils/movementSpecs.js'

function session(selected, segs, opts = {}, classifier = null) {
  const v = createMovementValidator(selected)
  const d = createMismatchDetector(selected)
  return simulate(segs, opts).map((f) => {
    const o = f.angles ? v.onFrame(f.angles, f.visibility, f.t) : v.onNoPose(f.t)
    return { t: f.t, label: f.label, o, m: d.onFrame(f.angles, f.visibility, f.t, o, classifier) }
  })
}


test('a correct first rep does not switch detection off: switching later is still caught', () => {
  const frames = session('dumbbell_bicep_curl', [{ exercise: 'dumbbell_bicep_curl', reps: 3 }, { exercise: 'squat', reps: 4 }])
  const switchT = frames.find((f) => f.label === 'squat').t
  const hit = frames.find((f) => f.t >= switchT && f.m.active)
  assert.ok(hit, 'switch never flagged')
  assert.ok(hit.t - switchT <= 4000, `flagged after ${hit.t - switchT} ms`)
})

test('switching back clears the alert after a valid rep', () => {
  const frames = session('squat', [{ exercise: 'squat', reps: 2 }, { exercise: 'pushup', reps: 4 }, { exercise: 'squat', reps: 3 }])
  assert.ok(frames.some((f) => f.m.active))
  assert.equal(frames.at(-1).m.active, false)
})

test('clean sessions, standing still and resting never raise an alert', () => {
  for (const ex of SELECTABLE_EXERCISES) {
    assert.ok(!session(ex, [{ exercise: ex, reps: 5 }]).some((f) => f.m.active), `${ex}: clean session flagged`)
    assert.ok(!session(ex, [{ movement: 'rest', reps: 3, repMs: 2500 }], { noise: 0.01 }).some((f) => f.m.active), `${ex}: resting flagged`)
  }
})

test('never names a non-selectable exercise, even when the classifier says so', () => {
  const frames = session('dumbbell_bicep_curl', [{ exercise: 'dumbbell_bicep_curl', reps: 2 }, { movement: 'front_raise', reps: 4, repMs: 1500 }],
    {}, { label: 'leg_raises', confidence: 0.95 })
  const active = frames.filter((f) => f.m.active)
  assert.ok(active.length > 0, 'front raise not flagged')
  assert.ok(active.every((f) => f.m.name == null || SELECTABLE_EXERCISES.includes(f.m.name)))
  assert.ok(active.every((f) => !/Leg Raises/i.test(f.m.message)))
})

test('names the exercise when another spec completes valid reps', () => {
  const frames = session('squat', [{ exercise: 'squat', reps: 2 }, { exercise: 'dumbbell_bicep_curl', reps: 5 }])
  assert.ok(frames.some((f) => f.m.active && f.m.name === 'dumbbell_bicep_curl'))
})

test('telemetry counts episodes and their duration', () => {
  const v = createMovementValidator('pushup'), d = createMismatchDetector('pushup')
  const fr = simulate([{ exercise: 'pushup', reps: 2 }, { exercise: 'squat', reps: 4 }, { exercise: 'pushup', reps: 3 }])
  for (const f of fr) d.onFrame(f.angles, f.visibility, f.t, v.onFrame(f.angles, f.visibility, f.t), null)
  const tm = d.telemetry(fr.at(-1).t)
  assert.ok(tm.count >= 1 && tm.totalMs > 1000, JSON.stringify(tm))
})
