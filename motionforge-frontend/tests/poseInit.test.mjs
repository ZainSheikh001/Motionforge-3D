// Pose model initialisation (src/hooks/poseInit.js): fresh init, re-init after the webcam,
// timeout → error → retry, heavy → full → lite fallback, cancellation by a newer init, and
// real download progress. The 15 Oct bug: Video file mode hung forever on "Initialising pose
// detection…" (slow CDN, no timeout; a webcam init still in flight left its Pose behind).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  initPoseModel, prefetchFiles, withTimeout, describeStage,
  PoseInitError, PoseInitCancelled, LOAD_ERROR,
} from '../src/hooks/poseInit.js'

/** Fake Pose factory: `behaviour[complexity]` = 'ok' | 'hang' | 'fail'. */
function factory(behaviour = {}) {
  const made = []
  const createPose = (c) => {
    const b = behaviour[c] ?? 'ok'
    const pose = {
      complexity: c, closed: false,
      initialize: () => (b === 'hang' ? new Promise(() => {}) : b === 'fail' ? Promise.reject(new Error('boom')) : Promise.resolve()),
      close() { this.closed = true },
    }
    made.push(pose)
    return pose
  }
  return { createPose, made }
}
const stagesOf = (log) => log.map((s) => s.stage)

test('fresh init: loading → warming → ready, with the first model', async () => {
  const { createPose, made } = factory()
  const log = []
  let warmed = 0
  const r = await initPoseModel({ createPose, complexities: [2, 1, 0], timeoutMs: 200, warmUp: async () => { warmed++ }, onStage: (s) => log.push(s) })
  assert.equal(r.complexity, 2)
  assert.equal(r.pose, made[0])
  assert.equal(warmed, 1)
  assert.deepEqual(stagesOf(log), ['loading', 'warming', 'ready'])
})

test('re-init after the webcam: a matching Pose is reused, a different one is replaced and closed', async () => {
  const { createPose, made } = factory()
  const camera = await initPoseModel({ createPose, complexities: [0], timeoutMs: 200 })
  // webcam again → same lite model, no download
  const log = []
  const again = await initPoseModel({ createPose, complexities: [0], timeoutMs: 200, existing: camera, onStage: (s) => log.push(s) })
  assert.equal(again.pose, camera.pose)
  assert.equal(made.length, 1)
  assert.ok(!stagesOf(log).includes('loading'))
  // then video file → heavy: a new Pose, the lite one closed (the old guard returned early here)
  const file = await initPoseModel({ createPose, complexities: [2, 1, 0], timeoutMs: 200, existing: again })
  assert.equal(file.complexity, 2)
  assert.notEqual(file.pose, camera.pose)
  assert.equal(camera.pose.closed, true)
})

test('timeout → error (never an infinite spinner) → retry succeeds', async () => {
  let behaviour = { 0: 'hang' }
  const createPose = (c) => factory(behaviour).createPose(c)
  const log = []
  const t0 = Date.now()
  await assert.rejects(
    initPoseModel({ createPose, complexities: [0], timeoutMs: 50, onStage: (s) => log.push(s) }),
    (e) => e instanceof PoseInitError && e.message === LOAD_ERROR && /timed out/.test(e.cause.message),
  )
  assert.ok(Date.now() - t0 < 1000)
  assert.equal(log.at(-1).stage, 'error')
  behaviour = { 0: 'ok' }                                    // connection back → Retry
  const r = await initPoseModel({ createPose, complexities: [0], timeoutMs: 50 })
  assert.equal(r.complexity, 0)
})

test('a download that hangs times out too', async () => {
  const { createPose } = factory()
  await assert.rejects(
    initPoseModel({ createPose, complexities: [2], timeoutMs: 40, prefetch: () => new Promise(() => {}) }),
    (e) => e instanceof PoseInitError && /download timed out/.test(e.cause.message),
  )
})

test('fallback: heavy hangs → full; heavy + full fail → lite; the failed Poses are closed', async () => {
  {
    const { createPose, made } = factory({ 2: 'hang' })
    const log = []
    const r = await initPoseModel({ createPose, complexities: [2, 1, 0], timeoutMs: 40, onStage: (s) => log.push(s) })
    assert.equal(r.complexity, 1)
    assert.equal(made[0].closed, true)
    assert.deepEqual(stagesOf(log), ['loading', 'fallback', 'loading', 'warming', 'ready'])
  }
  {
    const { createPose, made } = factory({ 2: 'fail', 1: 'fail' })
    const r = await initPoseModel({ createPose, complexities: [2, 1, 0], timeoutMs: 40 })
    assert.equal(r.complexity, 0)
    assert.deepEqual(made.map((p) => p.closed), [true, true, false])
  }
  {
    const { createPose } = factory({ 2: 'fail', 1: 'fail', 0: 'fail' })
    await assert.rejects(initPoseModel({ createPose, complexities: [2, 1, 0], timeoutMs: 40 }), PoseInitError)
  }
})

test('a warm-up failure also falls back', async () => {
  const { createPose } = factory()
  const r = await initPoseModel({
    createPose, complexities: [2, 1], timeoutMs: 40,
    warmUp: (p) => (p.complexity === 2 ? Promise.reject(new Error('gpu')) : Promise.resolve()),
  })
  assert.equal(r.complexity, 1)
})

test('cancelled by a newer init / stop: throws PoseInitCancelled and closes what it created', async () => {
  const { createPose, made } = factory()
  let cancelled = false
  const p = initPoseModel({
    createPose, complexities: [0], timeoutMs: 200,
    prefetch: async () => { await new Promise((r) => setTimeout(r, 20)) },
    warmUp: async () => { cancelled = true },               // e.g. the user switched to Video file
    isCancelled: () => cancelled,
  })
  await assert.rejects(p, PoseInitCancelled)
  assert.equal(made[0].closed, true)
})

test('withTimeout resolves normally and clears its timer', async () => {
  assert.equal(await withTimeout(Promise.resolve(7), 50), 7)
  await assert.rejects(withTimeout(new Promise(() => {}), 10, 'slow'), /slow/)
})

test('prefetchFiles reports real byte progress', async () => {
  const files = { '/a': 3, '/b': 5 }
  const fetchImpl = async (u, opts) => {
    const size = files[u]
    if (opts?.method === 'HEAD') return { ok: true, headers: { get: () => String(size) } }
    const chunks = [new Uint8Array(size - 1), new Uint8Array(1)]
    return { ok: true, body: { getReader: () => ({ read: async () => (chunks.length ? { done: false, value: chunks.shift() } : { done: true }) }) } }
  }
  const seen = []
  await prefetchFiles(['/a', '/b'], { fetchImpl, onProgress: (p) => seen.push(p) })
  assert.deepEqual(seen[0], { loaded: 0, total: 8 })
  assert.deepEqual(seen.at(-1), { loaded: 8, total: 8 })
  await assert.rejects(prefetchFiles(['/x'], { fetchImpl: async () => ({ ok: false, status: 404, headers: { get: () => null } }) }), /404/)
})

test('stage text: real MB, warming, fallback (no fixed "~40 MB")', () => {
  assert.deepEqual(describeStage({ stage: 'loading', complexity: 2, loaded: 12.5e6, total: 36.1e6 }),
    { title: 'Loading pose model (heavy)…', detail: '12.5 / 36.1 MB' })
  assert.equal(describeStage({ stage: 'warming', complexity: 1 }).title, 'Warming up…')
  assert.match(describeStage({ stage: 'fallback', complexity: 2 }).title, /lighter/)
})
