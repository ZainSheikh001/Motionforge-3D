// Engine regression fixes (15 Oct, docs/regression-oct15.md), every selectable exercise and view:
//   6 full + 3 partial → 6 valid, 3 partial_range (never dropped, never valid), 0 different
//   movement, no form flags on the full reps · a shallow rep's error is gone once back at the
//   start · a push-up held in the plank is never called a row (posture gates) · curl selected
//   while doing squats is still detected.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { simulate } from '../scripts/lib/exerciseSim.mjs'
import { createMovementSession } from '../src/utils/movementSession.js'
import { createMovementValidator } from '../src/utils/movementValidator.js'
import { _setModelForTesting, classifyExercise } from '../src/utils/exerciseClassifier.js'

_setModelForTesting(JSON.parse(readFileSync(new URL('../src/utils/exerciseClassifierModel.json', import.meta.url), 'utf8')))
const classify = (a) => (a ? classifyExercise(a) : null)

const VIEWS = { dumbbell_side_bend: [0] }
const VIEW_NAME = { 0: 'front', 45: 'diagonal', 90: 'side' }
const INTO = { pushup: [{ movement: 'get_down', reps: 1, repMs: 2000 }], dumbbell_bent_over_row: [{ movement: 'hinge_down', reps: 1, repMs: 1500 }] }
// partial reps: about half way → just short of the end band (ml-pipeline/fitness7/depth_sweep.mjs)
const PARTIAL = { squat: [0.45, 0.52, 0.58], dumbbell_bicep_curl: [0.45, 0.52, 0.58], pushup: [0.45, 0.52, 0.6],
  dumbbell_bent_over_row: [0.4, 0.47, 0.52], dumbbell_side_bend: [0.52, 0.56, 0.6] }
const isForm = (k) => !/^(range|partial_range|travel_|exercise_mismatch|different_movement)/.test(k)

/** stand · (into position) · 6 full + 3 partial reps, each followed by a return to the start · stand */
function fullPartialFrames(ex, yaw, arms) {
  const frames = []
  let t = 0
  const push = (fr) => { for (const f of fr) frames.push({ ...f, t: t + f.t }); t += fr.at(-1).t + 1000 / 30 }
  push(simulate([{ movement: 'stand', reps: 1, repMs: 1500 }, ...(INTO[ex] ?? [])], { yaw, noise: 0.004, seed: 5 }))
  const depths = [1, 1, 1, 1, 1, 1, ...PARTIAL[ex]]
  depths.forEach((depth, r) => {
    const side = arms === 'alternate' ? (r % 2 ? 'right' : 'left') : arms
    push(simulate([{ exercise: ex, reps: 1, depth, restMs: 900, ...(side ? { arms: side } : {}) }], { yaw, noise: 0.004, seed: 5 + frames.length }).map((f) => ({ ...f, partial: r >= 6 })))
  })
  push(simulate([{ movement: 'stand', reps: 1, repMs: 2500 }], { yaw, noise: 0.004, seed: 3 }))
  return frames
}

function runSession(ex, frames) {
  const s = createMovementSession(ex, { classify })
  let atStartSince = null, repKeys = new Set(), lastRepKeys = new Set(), carryMs = 0, prevT = null, reps = 0
  const names = new Set()
  for (const f of frames) {
    const o = s.onFrame(f.angles, f.visibility, f.t)
    reps += o.newReps.length
    const dt = prevT == null ? 0 : f.t - prevT; prevT = f.t
    if (o.mismatch.active && o.mismatch.name) names.add(o.mismatch.name)
    const units = Object.values(o.debug.units).filter((u) => u.stage !== 'missing')
    const inRep = units.some((u) => u.stage === 'moving' || u.stage === 'bottom')
    const shown = new Set([...o.errors.map((e) => e.key), ...(o.cue ? [o.cue.key] : [])])
    if (inRep) { for (const k of shown) repKeys.add(k); atStartSince = null }
    else if (units.length && units.every((u) => u.stage === 'ready')) {
      if (atStartSince == null) { atStartSince = f.t; lastRepKeys = repKeys; repKeys = new Set() }
      // ≥ 300 ms back at the start pose: nothing from the rep may still be shown
      if (reps > 0 && f.t - atStartSince >= 300 && [...shown].some((k) => lastRepKeys.has(k))) carryMs += dt
    }
  }
  const end = frames.at(-1).t
  return { reps: s.summary(end).reps, mismatchS: s.mismatchMs(end) / 1000, carryMs, names: [...names] }
}

for (const ex of ['squat', 'dumbbell_bicep_curl', 'pushup', 'dumbbell_bent_over_row', 'dumbbell_side_bend']) {
  for (const yaw of VIEWS[ex] ?? [0, 45, 90]) {
    for (const arms of ex === 'dumbbell_bicep_curl' || ex === 'dumbbell_bent_over_row' ? ['both', 'alternate'] : [null]) {
      test(`${ex} ${VIEW_NAME[yaw]}${arms ? ` (${arms})` : ''}: 6 full + 3 partial → 6 valid, 3 partial range, no flags, errors clear at the start`, () => {
        const frames = fullPartialFrames(ex, yaw, arms)
        const partialFrom = frames.find((f) => f.partial).t
        const r = runSession(ex, frames)
        const full = r.reps.filter((x) => x.end_t < partialFrom)
        const part = r.reps.filter((x) => x.end_t >= partialFrom)
        const tag = JSON.stringify(r.reps.map((x) => (x.valid ? 'V' : x.rejected_reason)))
        assert.equal(full.filter((x) => x.valid).length, 6, `full reps ${tag}`)
        assert.equal(part.length, 3, `every partial rep is logged (none dropped) ${tag}`)
        assert.equal(part.filter((x) => x.rejected_reason === 'partial_range').length, 3, `partial reps ${tag}`)
        assert.equal(r.reps.filter((x) => x.rejected_reason === 'different_movement').length, 0, tag)
        assert.deepEqual(full.flatMap((x) => x.errors_detected.filter(isForm)), [], 'no form flags on the full reps')
        assert.equal(r.mismatchS, 0)
        assert.equal(r.carryMs, 0, 'error still shown at the start pose after the rep')
      })
    }
  }
}

test('push-up held in the plank: never called a row, at any point', () => {
  for (const yaw of [0, 45, 90]) {
    const frames = simulate([{ movement: 'stand', reps: 1, repMs: 1500 }, ...INTO.pushup, { exercise: 'pushup', reps: 4, restMs: 500 },
      { exercise: 'pushup', reps: 1, repMs: 8000, depth: 0 }, { exercise: 'pushup', reps: 3, restMs: 1500 }], { yaw, noise: 0.004, seed: 5 })
    const r = runSession('pushup', frames)
    assert.ok(!r.names.includes('dumbbell_bent_over_row'), `yaw ${yaw}: ${r.names}`)
    assert.equal(r.reps.filter((x) => x.valid).length, 7, `yaw ${yaw}`)
  }
})

test('posture gate: the row validator never counts push-ups (prone legs = a different movement)', () => {
  for (const yaw of [0, 45, 90]) {
    const frames = simulate([{ movement: 'get_down', reps: 1, repMs: 2000 }, { exercise: 'pushup', reps: 6, restMs: 400 }], { yaw, noise: 0.004, seed: 3 })
    const v = createMovementValidator('dumbbell_bent_over_row')
    const events = []
    for (const f of frames) events.push(...v.onFrame(f.angles, f.visibility, f.t).repEvents)
    events.push(...v.flush(frames.at(-1).t))
    assert.equal(events.filter((e) => e.valid).length, 0, `yaw ${yaw}`)
  }
})

test('real wrong-exercise detection still works: curl selected, doing squats', () => {
  for (const yaw of [0, 45, 90]) {
    const frames = simulate([{ movement: 'stand', reps: 1, repMs: 1500 }, { exercise: 'dumbbell_bicep_curl', reps: 3, restMs: 500 },
      { exercise: 'squat', reps: 6, restMs: 300 }], { yaw, noise: 0.004, seed: 5 })
    const r = runSession('dumbbell_bicep_curl', frames)
    assert.ok(r.mismatchS > 3, `yaw ${yaw}: ${r.mismatchS}`)
    assert.equal(r.reps.filter((x) => x.valid).length, 3, 'only the curls count')
  }
})

test('a twitch (< 500 ms, short of the end band) stays a wobble — not a "Rep not counted"', () => {
  const frames = simulate([{ movement: 'stand', reps: 1, repMs: 1500 }, { exercise: 'dumbbell_bicep_curl', reps: 2, restMs: 800 },
    { exercise: 'dumbbell_bicep_curl', reps: 1, repMs: 500, depth: 0.5, restMs: 2500 }], { yaw: 0, noise: 0.004, seed: 5 })
  const r = runSession('dumbbell_bicep_curl', frames)
  assert.deepEqual(r.reps.map((x) => (x.valid ? 'V' : x.rejected_reason)), ['V', 'V'])
})
