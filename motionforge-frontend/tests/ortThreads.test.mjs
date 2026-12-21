// onnxruntime-web threads for the food models: loader served from /ort/ (not bundled), and the 1-thread
// fallback when a threaded start fails (fix/prod-photo-threads).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { ORT_FILES, chooseThreads, failKey, ortPaths, probeWorkerSource, wantedThreads, TINY_ONNX } from '../src/utils/nutrition/ortThreads.js'
import { NUTRITION } from '../src/utils/constants.js'

const src = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')

test('loader and .wasm come from <origin>/ort/, as absolute URLs', () => {
  assert.deepEqual(ortPaths('https://app.example'), {
    wasm: 'https://app.example/ort/ort-wasm-simd-threaded.jsep.wasm',
    mjs: 'https://app.example/ort/ort-wasm-simd-threaded.jsep.mjs',
  })
})

test('foodModels gives BOTH ORT copies (detector + Transformers.js) the public loader and the chosen threads', () => {
  const s = src('../src/hooks/foodModels.js')
  assert.match(s, /ort\.env\.wasm\.wasmPaths = paths/)
  assert.match(s, /ort\.env\.wasm\.numThreads = threads/)
  assert.match(s, /tf\.env\.backends\.onnx\.wasm\.wasmPaths = paths/)
  assert.match(s, /tf\.env\.backends\.onnx\.wasm\.numThreads = threads/)
  assert.doesNotMatch(s, /numThreads = self\.crossOriginIsolated/)   // the old, unprobed choice
})

test('copy script ships the loader + the probe ORT build in public/ort', () => {
  const s = src('../scripts/copy-food-models.mjs')
  for (const f of [ORT_FILES.wasm, ORT_FILES.mjs, ORT_FILES.probeOrt]) assert.ok(s.includes(`'${f}'`), f)
})

test('wanted threads: 1 without isolation, after a remembered failure, or on one core; else min(4, cores)', () => {
  assert.equal(wantedThreads({ isolated: false, cores: 8, failedBefore: false }), 1)
  assert.equal(wantedThreads({ isolated: true, cores: 8, failedBefore: true }), 1)
  assert.equal(wantedThreads({ isolated: true, cores: 1, failedBefore: false }), 1)
  assert.equal(wantedThreads({ isolated: true, cores: 2, failedBefore: false }), 2)
  assert.equal(wantedThreads({ isolated: true, cores: 16, failedBefore: false }), NUTRITION.ORT.MAX_THREADS)
})

test('fallback: a failed or silent probe means 1 thread (flagged so it is logged + remembered)', () => {
  const base = { isolated: true, cores: 8, failedBefore: false }
  assert.deepEqual(chooseThreads({ ...base, probe: { ok: true, ms: 900 } }), { threads: 4, reason: 'probe ok', probed: true })
  const bad = chooseThreads({ ...base, probe: { ok: false, error: 'document is not defined' } })
  assert.equal(bad.threads, 1); assert.equal(bad.failed, true); assert.match(bad.reason, /document is not defined/)
  assert.equal(bad.remember, true)
  const silent = chooseThreads({ ...base, probe: null })
  assert.equal(silent.threads, 1); assert.equal(silent.failed, true); assert.equal(silent.remember, true)
  const offline = chooseThreads({ ...base, probe: { ok: false, error: 'Failed to fetch dynamically imported module: https://a/ort/ort.webgpu.min.mjs' } })
  assert.equal(offline.threads, 1); assert.equal(offline.remember, false)   // network: probe again next time
  const remembered = chooseThreads({ ...base, failedBefore: true, probe: null })
  assert.equal(remembered.threads, 1); assert.equal(remembered.probed, false); assert.ok(!remembered.failed)
  assert.equal(failKey('1.22.0'), 'mf_ort_threads_failed:1.22.0')
})

test('probe model is a valid ONNX model (runs in onnxruntime-node: y = x)', async (t) => {
  let ort
  try { ort = createRequire(import.meta.url)('onnxruntime-node') } catch { t.skip('onnxruntime-node not installed'); return }
  const s = await ort.InferenceSession.create(TINY_ONNX)
  const out = await s.run({ x: new ort.Tensor('float32', new Float32Array([7]), [1]) })
  assert.equal(out.y.data[0], 7)
})

test('probe worker source: external ORT, the app loader, the wanted threads, wasm only', () => {
  const s = probeWorkerSource({ ortUrl: 'https://a/ort/ort.webgpu.min.mjs', paths: ortPaths('https://a'), threads: 4 })
  assert.match(s, /import\("https:\/\/a\/ort\/ort\.webgpu\.min\.mjs"\)/)
  assert.match(s, /ort-wasm-simd-threaded\.jsep\.mjs/)
  assert.match(s, /numThreads = 4/)
  assert.match(s, /executionProviders: \['wasm'\]/)
  assert.doesNotThrow(() => new Function('postMessage', 'performance', `return (async () => {${s.replace(/await import\(/, '(async()=>({}))(')}})`))
})

// --- the browser part (hooks/ortThreadProbe.js) with a fake Worker -------------------------------------
function fakeBrowser(workerBehaviour) {
  const store = new Map()
  globalThis.window = { localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) } }
  globalThis.self = { crossOriginIsolated: true }
  globalThis.location = { origin: 'https://app.example' }
  Object.defineProperty(globalThis, 'navigator', { value: { hardwareConcurrency: 8 }, configurable: true })
  URL.createObjectURL = () => 'blob:probe'
  URL.revokeObjectURL = () => {}
  const made = []
  globalThis.Worker = class {
    constructor(url, opts) { this.opts = opts; made.push(this); queueMicrotask(() => workerBehaviour(this)) }
    terminate() { this.terminated = true }
  }
  return { store, made }
}

test('probe: worker error → 1 thread, logged, remembered for this ORT version; next decision skips the probe', async () => {
  const { store, made } = fakeBrowser((w) => w.onerror({ message: 'Uncaught ReferenceError: document is not defined', preventDefault() {} }))
  const warn = console.warn, info = console.info, logs = []
  console.warn = (m) => logs.push(m); console.info = () => {}
  try {
    const mod = await import('../src/hooks/ortThreadProbe.js?fail')
    const c = await mod.decideOrtThreads('1.22.0-test')
    assert.equal(c.threads, 1)
    assert.equal(made.length, 1); assert.equal(made[0].opts.type, 'module'); assert.ok(made[0].terminated)
    assert.equal(store.get('mf_ort_threads_failed:1.22.0-test'), '1')
    assert.ok(logs.some((m) => /using 1 thread/.test(m)))
    mod.rememberThreadFailure('1.22.0-test')       // resets the per-page decision
    const again = await mod.decideOrtThreads('1.22.0-test')
    assert.equal(again.threads, 1); assert.equal(made.length, 1)   // no second probe
  } finally { console.warn = warn; console.info = info }
})

test('probe: answers ok → threads; silent worker → 1 thread after the timeout', async () => {
  fakeBrowser((w) => w.onmessage({ data: { ok: true, ms: 5 } }))
  const mod = await import('../src/hooks/ortThreadProbe.js?ok')
  const info = console.info; console.info = () => {}
  try { assert.equal((await mod.decideOrtThreads('v-ok')).threads, 4) } finally { console.info = info }
  fakeBrowser(() => {})
  const r = await mod.runThreadProbe({ origin: 'https://app.example', threads: 4, timeoutMs: 30 })
  assert.equal(r.ok, false); assert.match(r.error, /no answer in 30 ms/)
})
