// Real per-rep time (utils/repTiming.js via movementSession → rep.extra): steady simulated reps read their real
// time for every exercise (the engine's band-to-band duration_ms cut ~1/3 off), pauses at the start pose aren't
// counted, and the engine's own decisions (reps, duration_ms) are untouched.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { simulate } from '../scripts/lib/exerciseSim.mjs'
import { createMovementSession } from '../src/utils/movementSession.js'
import { _setModelForTesting } from '../src/utils/exerciseClassifier.js'

_setModelForTesting(JSON.parse(readFileSync(new URL('../src/utils/exerciseClassifierModel.json', import.meta.url), 'utf8')))

function run(exercise, { repMs = 3000, restMs = 0, hold = 0, arms = 'both', noise = 0.01, fps = 20 } = {}) {
  const frames = simulate([{ exercise, reps: 6, repMs, restMs, holdBottomMs: hold, arms }], { noise, fps, seed: 3 })
  const s = createMovementSession(exercise)
  let liveTimed = 0
  for (const f of frames) liveTimed += ((f.angles ? s.onFrame(f.angles, f.visibility, f.t) : s.onNoPose(f.t)).timedReps ?? []).length
  const reps = s.summary(frames.at(-1).t).reps.filter((r) => r.valid)
  return { reps, liveTimed, times: reps.slice(0, -1).map((r) => r.extra?.time_ms) }   // the last rep has no rest after it in the clip
}

const within = (times, target, tol, msg) => {
  for (const t of times) assert.ok(Math.abs(t - target) <= tol, `${msg}: ${times.join(', ')} vs ${target} ± ${tol}`)
}

test('steady 3 s reps read 3 s (± 0.2 s) for every exercise; the old band-to-band time read under 2 s', () => {
  for (const ex of ['squat', 'dumbbell_bicep_curl', 'pushup', 'dumbbell_shoulder_press', 'dumbbell_side_bend']) {
    const { reps, times } = run(ex)
    assert.equal(reps.length, 6, ex)
    within(times, 3000, 200, ex)
    assert.ok(reps.every((r) => r.duration_ms < 2100), ex)              // the engine value itself is unchanged
    assert.ok(reps.every((r) => r.extra.step_ms === 50), ex)            // 20 fps
  }
})

test('a pause at the start pose between reps is not part of the rep; a hold at the top is', () => {
  within(run('dumbbell_shoulder_press', { restMs: 1500 }).times, 3000, 200, 'press, 1.5 s rest')
  within(run('pushup', { restMs: 2000 }).times, 3000, 200, 'push-up, 2 s rest')
  within(run('dumbbell_shoulder_press', { repMs: 2000, hold: 1000 }).times, 3000, 200, 'press, 1 s hold at the top')
})

test('other tempos and 30 fps', () => {
  within(run('dumbbell_shoulder_press', { repMs: 1500 }).times, 1500, 200, 'fast press')
  within(run('dumbbell_shoulder_press', { repMs: 4500 }).times, 4500, 250, 'slow press')
  within(run('squat', { fps: 30, noise: 0 }).times, 3000, 150, 'squat 30 fps')
  within(run('dumbbell_bicep_curl', { repMs: 2500, restMs: 800 }).times, 2500, 200, 'curl')
})

test('every counted rep gets its time during the session (live cue), each once', () => {
  const { reps, liveTimed } = run('squat')
  assert.ok(liveTimed >= reps.length - 1 && liveTimed <= reps.length, `${liveTimed} of ${reps.length}`)
  assert.ok(reps.every((r) => r.extra.time_ms > 0 && r.extra.up_ms > 0 && r.extra.down_ms > 0))
})
