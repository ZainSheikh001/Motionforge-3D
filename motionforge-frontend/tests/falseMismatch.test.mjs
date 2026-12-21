// Bug (e2e 14 Oct): a squat-only session reported "Different movement detected: 66 s (detected
// as Push-up)", capping the score. The detector now (1) is armed only after a rep attempt or a
// still start pose — walking into place / setting up isn't evidence; (2) never names an
// exercise the torso doesn't fit — no push-up while upright; (3) counts mismatch time only
// while active — an episode that ends by resting ends when the rest began.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { simulate } from '../scripts/lib/exerciseSim.mjs'
import { createMovementSession } from '../src/utils/movementSession.js'

function run(selected, segments, classify = null) {
  const frames = simulate(segments)
  const s = createMovementSession(selected, classify ? { classify } : {})
  const names = new Set()
  let firstActive = null
  for (const f of frames) {
    const o = f.angles ? s.onFrame(f.angles, f.visibility, f.t) : s.onNoPose(f.t)
    if (o.mismatch?.active) {
      firstActive ??= f.t
      if (o.mismatch.name) names.add(o.mismatch.name)
    }
  }
  const end = frames.at(-1).t
  return { s, frames, end, names, firstActive, summary: s.summary(end), mismatchMs: s.mismatchMs(end) }
}
const segEnd = (frames, label) => Math.max(...frames.filter((f) => f.label === label).map((f) => f.t))

test('setup: walking about in front of the camera before the first squat is not a mismatch', () => {
  const r = run('squat', [{ movement: 'walk', reps: 10, repMs: 1000 }, { movement: 'stand', reps: 1, repMs: 1500 },
    { exercise: 'squat', reps: 8, restMs: 400 }])
  assert.equal(r.mismatchMs, 0, `mismatch ${r.mismatchMs} ms during setup`)
  assert.equal(r.summary.mismatchEpisodes.length, 0)
})

test('orientation gate: an upright body is never called a push-up, whatever the classifier says', () => {
  const alwaysPushup = () => ({ label: 'pushup', confidence: 0.99 })
  // arms moving, knees and hips still → not a squat; the torso stays upright all along
  const r = run('squat', [{ exercise: 'squat', reps: 2, restMs: 300 }, { movement: 'arm_wave', reps: 8, repMs: 1500 }], alwaysPushup)
  assert.ok(r.firstActive != null, 'the different movement is still detected')
  assert.ok(!r.names.has('pushup'), `named: ${[...r.names]}`)
  assert.ok(r.summary.mismatchEpisodes.every((e) => e.detected_as !== 'pushup'))
})

test('a horizontal body can still be named a push-up', () => {
  const r = run('squat', [{ exercise: 'squat', reps: 2, restMs: 300 }, { exercise: 'pushup', reps: 6, restMs: 300 }])
  assert.ok(r.names.has('pushup'), `named: ${[...r.names]}`)
})

test('mismatch time = time active: resting after a different movement is not counted', () => {
  const r = run('squat', [{ exercise: 'squat', reps: 2, restMs: 300 }, { exercise: 'dumbbell_bicep_curl', reps: 5, restMs: 0 },
    { movement: 'stand', reps: 1, repMs: 6000 }])
  const curlEnd = segEnd(r.frames, 'dumbbell_bicep_curl')
  assert.ok(r.firstActive != null && r.firstActive < curlEnd)
  // until the curls stopped + the motion signal's smoothing lag (~0.8 s to fall below the rest
  // threshold) — never the 3 s of rest the detector waits before clearing (old: +3.8 s)
  assert.ok(r.mismatchMs <= curlEnd - r.firstActive + 1000, `${r.mismatchMs} ms counted, active ${Math.round(curlEnd - r.firstActive)} ms`)
  assert.equal(r.summary.mismatchEpisodes.length, 1)
})

test('genuine squat sessions still have zero mismatch, and a real switch is still caught', () => {
  assert.equal(run('squat', [{ exercise: 'squat', reps: 12, restMs: 400 }]).mismatchMs, 0)
  const sw = run('squat', [{ exercise: 'squat', reps: 3, restMs: 300 }, { exercise: 'dumbbell_bicep_curl', reps: 8, restMs: 300 }])
  assert.ok(sw.firstActive != null && sw.firstActive - segEnd(sw.frames, 'squat') <= 4000)
})
