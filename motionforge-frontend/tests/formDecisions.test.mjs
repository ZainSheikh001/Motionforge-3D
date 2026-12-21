// Form-check decisions (15 Oct): row front-view advisory checks, squat knee valgus judged only in
// the rep front-on, and a minimum duration (the cue's SHOW_MS) before an error is recorded or
// costs rep accuracy — for every check.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { simulate } from '../scripts/lib/exerciseSim.mjs'
import { createMovementSession } from '../src/utils/movementSession.js'
import { MOVEMENT_SPECS } from '../src/utils/movementSpecs.js'
import { EXERCISES_BY_MODE, EXERCISE_META } from '../src/utils/exerciseCatalog.js'

function run(ex, frames) {
  const s = createMovementSession(ex)
  let betweenKnee = 0, prev = false
  for (const f of frames) {
    const o = f.angles ? s.onFrame(f.angles, f.visibility, f.t) : s.onNoPose(f.t)
    const on = (o.errors ?? []).some((e) => e.key.startsWith('knee_valgus'))
    if (on && !prev && !['moving', 'bottom'].includes(o.debug?.stage)) betweenKnee++
    prev = on
  }
  return { sum: s.summary(frames.at(-1).t), betweenKnee }
}
/** Frames with `fn(angles)` applied where `pick(frame)` is true. */
const tweak = (frames, pick, fn) => frames.map((f) => (f.angles && pick(f) ? { ...f, angles: fn({ ...f.angles }) } : f))

test('row elbow_wide / forearm_path: advisory front-on (cue, never reject), strict side-on', () => {
  for (const [field, value] of [['ShoulderAbductionDeg', 68], ['ForearmFromDownDeg', 85]]) {
    const at = (yaw) => {
      const base = simulate([{ movement: 'stand', reps: 1, repMs: 1500 }, { exercise: 'dumbbell_bent_over_row', reps: 4, restMs: 500 },
        { movement: 'stand', reps: 1, repMs: 2500 }], { yaw, seed: 3 })
      // past the check's limit, below the "different movement" patterns (fly > 75°, curl > 100°)
      const frames = tweak(base, (f) => f.label === 'dumbbell_bent_over_row' && f.ph > 0.25,
        (a) => ({ ...a, [`left${field}`]: value, [`right${field}`]: value }))
      return run('dumbbell_bent_over_row', frames).sum
    }
    const front = at(0), side = at(90)
    assert.equal(front.reps.filter((r) => r.valid).length, 4, `${field} front: ${JSON.stringify(front.rejectedByReason)}`)
    assert.ok(Object.keys(front.errorCounts).some((k) => /elbow_wide|forearm_path/.test(k)), `${field}: still cued front-on`)
    assert.ok(side.reps.filter((r) => r.valid).length < 4, `${field} side: ${JSON.stringify(side.rejectedByReason)}`)
  }
  assert.deepEqual(MOVEMENT_SPECS.dumbbell_bent_over_row.stabilizers.filter((s) => s.advisoryViews).map((s) => [s.id, s.advisoryViews]),
    [['elbow_wide', ['front']], ['forearm_path', ['front']]])
})

test('row camera hint asks for side-on or 45°', () => {
  const row = EXERCISE_META.dumbbell_bent_over_row           // hidden from the picker since 2026-12-05; metadata kept
  assert.equal(row.cameraHint, 'For rows, stand side-on or at 45° to the camera.')
})

test('squat knee valgus front-on: never cued or recorded in the standing start pose', () => {
  // knees caving the whole time (standing included), front camera
  const frames = simulate([{ movement: 'stand', reps: 1, repMs: 1500 }, { exercise: 'squat', reps: 4, fault: 'knee_valgus_step', restMs: 1500 }], { yaw: 0, seed: 3 })
  const { sum, betweenKnee } = run('squat', frames)
  assert.equal(betweenKnee, 0)
  assert.ok(sum.reps.some((r) => r.errors_detected.includes('knee_valgus')), 'still judged during the rep')
  assert.deepEqual(MOVEMENT_SPECS.squat.stabilizers.find((s) => s.id === 'knee_valgus').repOnlyViews, ['front'])
})

test('minimum duration: a blip shorter than SHOW_MS is not recorded and costs no accuracy; a sustained fault is', () => {
  const base = simulate([{ movement: 'stand', reps: 1, repMs: 1500 }, { exercise: 'squat', reps: 1, restMs: 0 }, { movement: 'stand', reps: 1, repMs: 2500 }], { yaw: 0, seed: 3 })
  const bottom = base.filter((f) => f.label === 'squat').sort((a, b) => Math.abs(a.ph - 0.5) - Math.abs(b.ph - 0.5))
  const valgusAt = (n) => {
    const ts = new Set(bottom.slice(0, n).map((f) => f.t))
    return run('squat', tweak(base, (f) => ts.has(f.t), (a) => ({ ...a, kneeAnkleWidthRatio: 0.45 }))).sum.reps[0]
  }
  const clean = run('squat', base).sum.reps[0]
  const blip = valgusAt(2)                                  // 2 frames ≈ 67 ms (the 15 Oct rep 5: 86 ms)
  const held = valgusAt(12)                                 // 12 frames ≈ 400 ms
  assert.equal(clean.errors_detected.length, 0)
  assert.equal(blip.errors_detected.includes('knee_valgus'), false, JSON.stringify(blip.errors_detected))
  assert.equal(blip.accuracy_score, clean.accuracy_score)
  assert.ok(held.errors_detected.includes('knee_valgus'), JSON.stringify(held.errors_detected))
  assert.ok(held.accuracy_score < clean.accuracy_score)
  assert.equal(blip.valid, clean.valid)                     // accept / reject unchanged
})
