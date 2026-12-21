// Live retest (15 Oct, second round):
//  1. curl / side bend / row: a half rep is "partial range" even when it reaches the end band —
//     a valid rep also covers spec.personalRange.fraction of the user's usual range
//  3. push-up body-line checks fire on real-footage magnitudes (per-view limits): hip sag held
//     1 s → hip_sag; plank with hips piked → hip_pike
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { simulate } from '../scripts/lib/exerciseSim.mjs'
import { createMovementSession } from '../src/utils/movementSession.js'
import { createLandmarkStabilizer } from '../src/utils/landmarkStabilizer.js'
import { MOVEMENT_SPECS } from '../src/utils/movementSpecs.js'

const INTO = { pushup: [{ movement: 'get_down', reps: 1, repMs: 2000 }], dumbbell_bent_over_row: [{ movement: 'hinge_down', reps: 1, repMs: 1500 }] }
// half reps: curl / row reach the end band (112° / 138°) at this depth, side bend doesn't
const HALF = { dumbbell_bicep_curl: 0.6, dumbbell_bent_over_row: 0.6, dumbbell_side_bend: 0.5, squat: 0.5, pushup: 0.5 }

function sixPlusThree(ex, yaw) {
  const frames = []
  let t = 0
  const push = (fr, extra = {}) => { for (const f of fr) frames.push({ ...f, ...extra, t: t + f.t }); t += fr.at(-1).t + 1000 / 30 }
  push(simulate([{ movement: 'stand', reps: 1, repMs: 1500 }, ...(INTO[ex] ?? [])], { yaw, noise: 0.004, seed: 5 }))
  ;[1, 1, 1, 1, 1, 1, HALF[ex], HALF[ex], HALF[ex]].forEach((depth, r) =>
    push(simulate([{ exercise: ex, reps: 1, depth, restMs: 900 }], { yaw, noise: 0.004, seed: 9 + r }), { half: r >= 6 }))
  push(simulate([{ movement: 'stand', reps: 1, repMs: 2500 }], { yaw, noise: 0.004, seed: 3 }))
  const s = createMovementSession(ex)
  for (const f of frames) s.onFrame(f.angles, f.visibility, f.t)
  const halfFrom = frames.find((f) => f.half).t
  const reps = s.summary(frames.at(-1).t).reps
  return { full: reps.filter((r) => r.end_t < halfFrom), half: reps.filter((r) => r.end_t >= halfFrom) }
}

for (const ex of ['dumbbell_bicep_curl', 'dumbbell_side_bend', 'dumbbell_bent_over_row', 'squat', 'pushup']) {
  for (const yaw of ex === 'dumbbell_side_bend' ? [0] : [0, 45, 90]) {
    test(`${ex} yaw ${yaw}: 6 full + 3 half → 6 valid, 3 partial range`, () => {
      const { full, half } = sixPlusThree(ex, yaw)
      const tag = JSON.stringify([...full, ...half].map((r) => (r.valid ? 'V' : r.rejected_reason)))
      assert.equal(full.filter((r) => r.valid).length, 6, tag)
      assert.equal(half.length, 3, tag)
      assert.ok(half.every((r) => r.rejected_reason === 'partial_range'), tag)
    })
  }
}

test('personal range only for curl, side bend and row (squat / push-up counting unchanged)', () => {
  assert.deepEqual(Object.keys(MOVEMENT_SPECS).filter((k) => MOVEMENT_SPECS[k].personalRange).sort(),
    ['dumbbell_bent_over_row', 'dumbbell_bicep_curl', 'dumbbell_side_bend'])
})

function pushupHold(fault, yaw, fps) {
  const frames = simulate([{ movement: 'get_down', reps: 1, repMs: 2000 }, { exercise: 'pushup', reps: 2, restMs: 400 },
    { exercise: 'pushup', reps: 1, repMs: 1000, depth: 0, fault }, { exercise: 'pushup', reps: 1, repMs: 1000, depth: 0 }], { yaw, fps, noise: 0.004, seed: 4 })
  const s = createMovementSession('pushup')
  const shown = new Set()
  for (const f of frames) for (const e of s.onFrame(f.angles, f.visibility, f.t).errors) shown.add(e.key)
  return shown
}

test('push-up: hip sag held 1 s → hip_sag; hips piked in the plank → hip_pike (side, diagonal; 30 and 15 fps)', () => {
  for (const yaw of [90, 45]) for (const fps of [30, 15]) {
    assert.ok(pushupHold('hip_sag', yaw, fps).has('hip_sag'), `sag yaw ${yaw} ${fps} fps`)
    assert.ok(pushupHold('hip_pike', yaw, fps).has('hip_pike'), `pike yaw ${yaw} ${fps} fps`)
    const clean = pushupHold(null, yaw, fps)
    assert.ok(!clean.has('hip_sag') && !clean.has('hip_pike'), `clean plank yaw ${yaw} ${fps} fps: ${[...clean]}`)
  }
})

// ── landmark stabilizer (utils/landmarkStabilizer.js) ─────────────────────────────────────
const pose = (dx = 0, vis = 0.9) => Array.from({ length: 33 }, (_, i) => ({ x: 0.4 + (i % 5) * 0.03 + dx, y: 0.2 + Math.floor(i / 5) * 0.08, z: 0, visibility: vis }))

test('stabilizer: a one-frame jump is replaced by the last good position, held ≤ 200 ms, then unreliable', () => {
  const st = createLandmarkStabilizer()
  st.process(pose(), pose(), 0, 30)
  const jumped = pose(); jumped[14] = { ...jumped[14], x: jumped[14].x + 0.4 }
  let o = st.process(jumped, jumped, 33, 30)
  assert.ok(Math.abs(o.image[14].x - pose()[14].x) < 1e-6, 'held at the last good position')
  assert.ok(o.image[14].visibility >= 0.5, 'still usable while held')
  // the jump persists for longer than the hold → marked unreliable (visibility 0), not used
  for (let t = 66; t <= 300; t += 33) o = st.process(jumped, jumped, t, 30)
  assert.ok(o.image[14].visibility === 0 || Math.abs(o.image[14].x - jumped[14].x) < 1e-6)
})

test('stabilizer: low visibility → hold, then unreliable; key joints unreliable > 1 s reported', () => {
  const st = createLandmarkStabilizer()
  st.process(pose(), pose(), 0, 30)
  const hidden = pose(0, 0.1)
  let o
  for (let t = 33; t <= 1300; t += 33) o = st.process(hidden, hidden, t, 30)
  assert.equal(o.image[23].visibility, 0)
  assert.ok(st.unreliableMs([23, 24], 1300) > 1000)
})

test('stabilizer: below 20 fps landmarks are smoothed more (smaller frame-to-frame jitter)', () => {
  const jitter = (fps) => {
    const st = createLandmarkStabilizer()
    let prev = null, sum = 0
    for (let i = 0; i < 60; i++) {
      const p = pose((i % 2 ? 1 : -1) * 0.004)
      const o = st.process(p, p, (i * 1000) / fps, fps)
      if (prev != null) sum += Math.abs(o.image[0].x - prev)
      prev = o.image[0].x
    }
    return sum
  }
  assert.ok(jitter(15) < jitter(30) * 0.8, `${jitter(15)} vs ${jitter(30)}`)
})
