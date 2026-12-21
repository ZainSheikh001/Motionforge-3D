// Warm-up (utils/warmup.js + utils/warmupLibrary.js): the chosen exercise's own GIF moves (team decision 2026-12-08:
// every warm-up screen shows a GIF), no duplicates when several exercises are passed, a practice set per exercise (shown
// on the finish screen), "Go gently" for a Medium / High joint, every GIF on disk, the player's clock, and "done today"
// on this device. Text + pictures only — nothing here touches the engine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

if (!globalThis.localStorage) {
  const m = new Map()
  globalThis.localStorage = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() }
}
const { buildWarmup, warmupSteps, isWarmupDone, markWarmupDone, moveSeconds, stepRemaining, totalRemaining, formatClock } =
  await import('../src/utils/warmup.js')
const { MOVES, GENERAL, BY_EXERCISE, PRACTICE_SET, GENTLE_NOTE, WARMUP_TIME } = await import('../src/utils/warmupLibrary.js')
const { VISIBLE_EXERCISES } = await import('../src/utils/exerciseCatalog.js')

const ids = (w) => w.moves.map((m) => m.id)

test('each exercise: its own 2 GIF moves, in order, and its practice set', () => {
  assert.deepEqual(GENERAL, [])
  const expected = {
    squat: ['leg_swings', 'good_mornings'],
    dumbbell_bicep_curl: ['wrist_circles', 'elbow_bend'],
    dumbbell_shoulder_press: ['arm_circles', 'wall_slides'],
    dumbbell_side_bend: ['side_reach', 'trunk_rotations'],
    pushup: ['scapular_pushups', 'plank'],
  }
  for (const ex of VISIBLE_EXERCISES) {
    const w = buildWarmup([ex])
    assert.deepEqual(ids(w), expected[ex], ex)
    assert.deepEqual(w.practice, [{ exercise: ex, text: PRACTICE_SET[ex], note: null }], ex)
    assert.ok(w.moves.every((m) => m.name && m.amount && m.cue && m.gif && m.exercise === ex && m.note === null), ex)
  }
})

test('every move screen has a GIF (the player never shows a move without one)', () => {
  for (const ex of VISIBLE_EXERCISES) {
    const steps = warmupSteps(buildWarmup([ex]))
    assert.ok(steps.length >= 2, ex)
    assert.ok(steps.every((s) => s.kind === 'move' && s.gif), ex)
  }
  assert.ok(Object.values(MOVES).every((m) => m.gif))
})

test('several exercises: no duplicate move, in the order given', () => {
  const w = buildWarmup(['squat', 'dumbbell_shoulder_press', 'pushup', 'squat'])
  assert.deepEqual(ids(w), ['leg_swings', 'good_mornings', 'arm_circles', 'wall_slides', 'scapular_pushups', 'plank'])
  assert.deepEqual(w.practice.map((p) => p.exercise), ['squat', 'dumbbell_shoulder_press', 'pushup'])
})

test('a Medium shoulder adds "Go gently" to the shoulder press (moves + practice), not to the squat', () => {
  const w = buildWarmup(['squat', 'dumbbell_shoulder_press'], { shoulder: 'Medium', knee: 'Low' })
  const press = w.moves.filter((m) => m.exercise === 'dumbbell_shoulder_press')
  assert.ok(press.length && press.every((m) => m.note === GENTLE_NOTE))
  assert.equal(w.practice.find((p) => p.exercise === 'dumbbell_shoulder_press').note, GENTLE_NOTE)
  assert.ok(w.moves.filter((m) => m.exercise === 'squat').every((m) => m.note === null))
  assert.equal(w.practice.find((p) => p.exercise === 'squat').note, null)
  // the regions object from Joint Health works the same; High too; Low doesn't
  assert.ok(buildWarmup(['dumbbell_shoulder_press'], { shoulder: { level: 'High' } }).moves.every((m) => m.note === GENTLE_NOTE))
  assert.ok(buildWarmup(['dumbbell_shoulder_press'], { shoulder: { level: 'Low' } }).moves.every((m) => m.note === null))
  // the squat loads the knee
  assert.ok(buildWarmup(['squat'], { knee: { level: 'Medium' } }).moves.every((m) => m.note === GENTLE_NOTE))
})

test('an exercise with no entry gets no moves (no warm-up card)', () => {
  assert.deepEqual(ids(buildWarmup(['deadlift'])), [])
  assert.deepEqual(buildWarmup(['deadlift']).practice, [])
  assert.deepEqual(ids(buildWarmup([])), [])
})

test('every GIF path in MOVES exists in public/warmups/', () => {
  const pub = fileURLToPath(new URL('../public', import.meta.url))
  const gifs = Object.values(MOVES).map((m) => m.gif)
  assert.equal(gifs.length, 10)
  for (const g of gifs) {
    assert.match(g, /^\/warmups\/[a-z-]+\.gif$/)
    assert.ok(existsSync(pub + g) && statSync(pub + g).size > 0, g)
  }
})

test('time: the plank 20 s, other moves 45 s; the estimate is the real total', () => {
  assert.equal(moveSeconds('plank'), 20)
  assert.equal(moveSeconds('leg_swings'), WARMUP_TIME.MOVE_S)
  const sq = buildWarmup(['squat'])
  assert.equal(sq.total_s, 90)
  assert.equal(sq.estMinutes, 2)                         // 90 s → about 2 min
  assert.equal(buildWarmup(['pushup']).total_s, 65)      // 45 + 20
  assert.equal(warmupSteps(sq).reduce((a, s) => a + s.seconds, 0), sq.total_s)
  assert.ok(buildWarmup(VISIBLE_EXERCISES).estMinutes <= WARMUP_TIME.MAX_MIN)
})

test('player clock: each step counts down from its own time; the total counts the rest', () => {
  const steps = warmupSteps(buildWarmup(['pushup']))     // scapular push-ups 45 · plank 20
  assert.deepEqual(steps.map((s) => s.seconds), [45, 20])
  assert.equal(stepRemaining(steps, 0, 0), 45)
  assert.equal(stepRemaining(steps, 0, 400), 45)         // rounds up: never shows 0 before the time is over
  assert.equal(stepRemaining(steps, 0, 44_100), 1)
  assert.equal(stepRemaining(steps, 0, 45_000), 0)
  assert.equal(stepRemaining(steps, 0, 99_000), 0)       // never negative
  assert.equal(totalRemaining(steps, 0, 0), 65)
  assert.equal(totalRemaining(steps, 0, 10_000), 35 + 20)
  assert.equal(totalRemaining(steps, 1, 20_000), 0)
  assert.equal(formatClock(65), '1:05')
  assert.equal(formatClock(0), '0:00')
})

test('"done today" is remembered per user, day and session', () => {
  localStorage.clear()
  assert.equal(isWarmupDone('u1', '2026-12-08', 'squat'), false)
  markWarmupDone('u1', '2026-12-08', 'squat')
  markWarmupDone('u1', '2026-12-08', 'squat')
  assert.equal(isWarmupDone('u1', '2026-12-08', 'squat'), true)
  assert.equal(isWarmupDone('u1', '2026-12-08', 'pushup'), false)
  assert.equal(isWarmupDone('u2', '2026-12-08', 'squat'), false)
  assert.equal(isWarmupDone('u1', '2026-12-09', 'squat'), false)
  assert.deepEqual(JSON.parse(localStorage.getItem('mf_warmup_done:u1:2026-12-08')), ['squat'])
})
