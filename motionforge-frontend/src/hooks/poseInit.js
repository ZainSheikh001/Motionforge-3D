/**
 * MediaPipe Pose initialisation as a small, testable state machine (no React, no globals —
 * the Pose factory, fetch and warm-up are injected).
 *
 *   stages:  loading (model download, with real byte progress) → warming (first inference)
 *            → ready  ·  or error ("Couldn't load the pose model: check your connection")
 *   every stage is bounded by a timeout — never an infinite spinner
 *   models:  tried in order (file mode: heavy → full → lite; camera: lite); a failure or a
 *            timeout falls back to the next
 *   cancel:  isCancelled() is checked after every await — a newer init / stop wins and an
 *            older one closes what it created (switching webcam ↔ file mid-download used to
 *            leave the old init's Pose behind, and the new one returned early on it)
 *   reuse:   an existing ready Pose with the same model is reused (no re-download)
 */

export const MODEL_FILES = { 0: 'pose_landmark_lite.tflite', 1: 'pose_landmark_full.tflite', 2: 'pose_landmark_heavy.tflite' }
export const MODEL_NAMES = { 0: 'lite', 1: 'full', 2: 'heavy' }
/** Files every model needs (wasm + graph), fetched once with progress. */
export const SHARED_FILES = ['pose_solution_simd_wasm_bin.wasm', 'pose_solution_packed_assets.data', 'pose_web.binarypb']
export const LOAD_ERROR = "Couldn't load the pose model: check your connection"

export class PoseInitCancelled extends Error {
  constructor() { super('pose init cancelled'); this.name = 'PoseInitCancelled' }
}
export class PoseInitError extends Error {
  constructor(message, cause) { super(message); this.name = 'PoseInitError'; this.cause = cause }
}

/** Reject with `message` if `promise` hasn't settled within `ms`. */
export function withTimeout(promise, ms, message = 'timed out') {
  let id
  return Promise.race([
    Promise.resolve(promise).finally(() => clearTimeout(id)),
    new Promise((_, reject) => { id = setTimeout(() => reject(new Error(message)), ms) }),
  ])
}

/**
 * Fetch files once (warms the HTTP / service-worker cache MediaPipe then reads from) and
 * report real progress: onProgress({ loaded, total }) in bytes (total = 0 when unknown).
 */
export async function prefetchFiles(urls, { fetchImpl = globalThis.fetch, onProgress = () => {} } = {}) {
  if (!fetchImpl) return
  let loaded = 0
  const sizes = await Promise.all(urls.map(async (u) => {
    try {
      const r = await fetchImpl(u, { method: 'HEAD' })
      return Number(r.headers?.get?.('content-length')) || 0
    } catch { return 0 }
  }))
  const total = sizes.reduce((a, b) => a + b, 0)
  onProgress({ loaded, total })
  for (const u of urls) {
    const res = await fetchImpl(u)
    if (!res.ok) throw new Error(`${u}: HTTP ${res.status}`)
    const reader = res.body?.getReader?.()
    if (!reader) { await res.arrayBuffer(); loaded += sizes[urls.indexOf(u)]; onProgress({ loaded, total }); continue }
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      loaded += value.byteLength
      onProgress({ loaded, total })
    }
  }
}

/**
 * @param createPose   (complexity) → a Pose-like object { initialize(), close(), … }
 * @param complexities models to try, in order
 * @param timeoutMs    per stage (download, initialise, warm-up)
 * @param prefetch     async (complexity, onProgress) → void (download with progress), optional
 * @param warmUp       async (pose) → void (first inference), optional
 * @param onStage      ({ stage, complexity, loaded?, total?, error? }) → void
 * @param isCancelled  () → bool
 * @param existing     { pose, complexity } | null — reused when the first model matches
 * @returns { pose, complexity }
 */
export async function initPoseModel({
  createPose, complexities, timeoutMs, prefetch = null, warmUp = null,
  onStage = () => {}, isCancelled = () => false, existing = null,
}) {
  let lastErr = null
  const check = (made) => { if (isCancelled()) { if (made) safeClose(made); throw new PoseInitCancelled() } }
  for (const c of complexities) {
    let pose = null, made = null
    try {
      if (existing && existing.complexity === c) {
        pose = existing.pose
      } else {
        onStage({ stage: 'loading', complexity: c, loaded: 0, total: 0 })
        if (prefetch) await withTimeout(prefetch(c, (p) => onStage({ stage: 'loading', complexity: c, ...p })), timeoutMs, 'model download timed out')
        check(null)
        pose = made = createPose(c)
        await withTimeout(pose.initialize(), timeoutMs, 'model initialisation timed out')
        check(made)
      }
      onStage({ stage: 'warming', complexity: c })
      if (warmUp) await withTimeout(warmUp(pose), timeoutMs, 'warm-up timed out')
      check(made)
      if (existing && existing.pose !== pose) safeClose(existing.pose)
      onStage({ stage: 'ready', complexity: c })
      return { pose, complexity: c }
    } catch (err) {
      if (err instanceof PoseInitCancelled) throw err
      lastErr = err
      if (made) safeClose(made)
      if (existing && existing.pose === pose) existing = null          // the reused one failed too
      onStage({ stage: 'fallback', complexity: c, error: err })
    }
  }
  onStage({ stage: 'error', error: lastErr })
  throw new PoseInitError(LOAD_ERROR, lastErr)
}

function safeClose(p) {
  try { p?.close?.() } catch { /* already closed */ }
}

/** Loading-overlay text for a stage: { title, detail } (real MB when the size is known). */
export function describeStage(s) {
  const name = MODEL_NAMES[s?.complexity] ?? ''
  const mb = (b) => (b / 1e6).toFixed(1)
  switch (s?.stage) {
    case 'loading':
      return {
        title: `Loading pose model${name ? ` (${name})` : ''}…`,
        detail: s.total ? `${mb(s.loaded || 0)} / ${mb(s.total)} MB` : 'Starting download…',
      }
    case 'fallback':
      return { title: 'Trying a lighter pose model…', detail: `The ${name || 'previous'} model didn't load in time` }
    case 'warming':
      return { title: 'Warming up…', detail: `Pose model (${name}) loaded, first run` }
    case 'ready':
      return { title: 'Starting video…', detail: 'Pose detection ready' }
    default:
      return { title: 'Initialising pose detection…', detail: '' }
  }
}
