import { test } from 'node:test'
import assert from 'node:assert/strict'
import { simulate, runValidator } from '../scripts/lib/exerciseSim.mjs'
import { createMovementValidator, estimateView } from '../src/utils/movementValidator.js'
import { SELECTABLE_EXERCISES } from '../src/utils/movementSpecs.js'

const run = (ex, segs, opts) => runValidator(createMovementValidator(ex), simulate(segs, opts))

test('clean reps of every exercise are all counted', () => {
  for (const ex of SELECTABLE_EXERCISES) {
    const r = run(ex, [{ exercise: ex, reps: 4, restMs: 400 }])
    assert.equal(r.valid, 4, `${ex}: ${r.valid} valid, rejected ${JSON.stringify(r.reasons)}`)
  }
})

test('half reps after full reps are rejected as partial range, not counted', () => {
  // Half reps show up after full ones (fatigue): the bands are wide enough for real-footage
  // foreshortening, so the user's own range (from the full reps) is what catches them.
  for (const ex of SELECTABLE_EXERCISES) {
    const r = run(ex, [{ exercise: ex, reps: 2, restMs: 300 }, { exercise: ex, reps: 3, depth: 0.45, restMs: 400 }])
    const half = r.events.slice(2)
    assert.equal(half.filter((e) => e.valid).length, 0, `${ex}: half reps counted`)
  }
})

test('a bounce at the bottom and pauses still count as one rep each', () => {
  const r = run('squat', [{ exercise: 'squat', reps: 3, holdBottomMs: 700, bounce: true, restMs: 400 }])
  assert.equal(r.valid, 3)
  const p = run('pushup', [{ exercise: 'pushup', reps: 2, holdBottomMs: 1500, holdTopMs: 1500 }])
  assert.equal(p.valid, 2)
})

// curl stabilizers are advisory (they don't separate good from bad curls in the video dataset,
// train_form_rules.py): a brief fault is recorded on the rep and costs accuracy, the rep still
// counts; a fault for most of the rep (ADVISORY_REJECT_SHARE) means a different movement
test('curl: brief stabilizer fault is recorded but the rep counts (advisory)', () => {
  const r = run('dumbbell_bicep_curl', [{ exercise: 'dumbbell_bicep_curl', reps: 3, fault: 'elbow_drift_step', faultRep: 1, faultStart: 0.7, restMs: 400 }])
  assert.equal(r.valid, 3)
  assert.ok(r.events.some((e) => e.errors.some((k) => k.startsWith('elbow_drift') || k.startsWith('upper_arm_swing')) && e.accuracy < 100),
    JSON.stringify(r.events.map((e) => e.errors)))
})

test('curl: stabilizer off for most of the rep still rejects it, with the matching reason', () => {
  const cases = { body_swing: 'body_swing', elbow_drift: 'arm_swing' }
  for (const [fault, reason] of Object.entries(cases)) {
    const r = run('dumbbell_bicep_curl', [{ exercise: 'dumbbell_bicep_curl', reps: 3, fault, restMs: 400 }])
    assert.ok(r.valid < 3, fault)
    assert.ok(r.events.some((e) => e.reasons.includes(reason)), `${fault}: ${JSON.stringify(r.reasons)}`)
  }
})

test('curl partial range is still rejected', () => {
  const r = run('dumbbell_bicep_curl', [{ exercise: 'dumbbell_bicep_curl', reps: 3, depth: 0.55, restMs: 400 }])
  assert.equal(r.valid, 0)
  assert.ok(r.events.every((e) => e.reasons.includes('partial_range')), JSON.stringify(r.reasons))
})

test('row: arm moving forward or sideways while hinged is never counted and turns the arm red', () => {
  for (const fault of ['arm_forward', 'arm_sideways']) {
    const r = run('dumbbell_bent_over_row', [{ exercise: 'dumbbell_bent_over_row', reps: 3, fault }])
    assert.equal(r.valid, 0, fault)
    assert.ok(r.outs.some((o) => o.jointStates[13] === 'off' || o.jointStates[14] === 'off'), `${fault}: arm never red`)
  }
})

test('alternating curls count one rep per arm cycle; two-arm curls count once', () => {
  assert.equal(run('dumbbell_bicep_curl', [{ exercise: 'dumbbell_bicep_curl', arms: 'alternate', reps: 6, restMs: 400 }]).valid, 6)
  assert.equal(run('dumbbell_bicep_curl', [{ exercise: 'dumbbell_bicep_curl', arms: 'both', reps: 4, restMs: 400 }]).valid, 4)
})

test('hidden joints pause counting and are never shown green', () => {
  const vis = Object.fromEntries([13, 14, 15, 16].map((i) => [i, 0.1]))
  const r = run('dumbbell_bicep_curl', [{ exercise: 'dumbbell_bicep_curl', reps: 3, vis }])
  assert.equal(r.events.length, 0)
  assert.ok(r.outs.every((o) => ![13, 14, 15, 16].some((i) => o.jointStates[i] === 'ok')))
  assert.ok(r.outs.some((o) => o.status === 'missing' && /visible/.test(o.message)))
})

test('side bends from a side-on camera pause with a view hint instead of counting', () => {
  const r = run('dumbbell_side_bend', [{ exercise: 'dumbbell_side_bend', reps: 3 }], { yaw: 90 })
  assert.equal(r.events.length, 0)
  assert.ok(r.outs.some((o) => o.status === 'wrong_view' && o.message))
})

test('mirrored camera and 15 fps give the same counts', () => {
  assert.equal(run('dumbbell_bent_over_row', [{ exercise: 'dumbbell_bent_over_row', reps: 4, restMs: 400 }], { mirror: true }).valid, 4)
  assert.equal(run('squat', [{ exercise: 'squat', reps: 4, restMs: 400 }], { fps: 15 }).valid, 4)
})

test('view estimate from the shoulder facing ratio', () => {
  assert.equal(estimateView(0.98), 'front')
  assert.equal(estimateView(0.7), 'diagonal')
  assert.equal(estimateView(0.1), 'side')
})
