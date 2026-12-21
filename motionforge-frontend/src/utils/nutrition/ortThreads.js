// onnxruntime-web threads for the food models (pure parts; the browser probe is hooks/ortThreadProbe.js).
//
// Why a probe: ORT remembers a failed start for the rest of the page ("previous call to
// 'initializeWebAssembly()' failed"), so a threaded start that fails can't be retried with 1 thread in the
// same ORT. The threaded start is therefore tried first in a throwaway worker (its own ORT, same loader and
// .wasm files); only if that works do the real models get threads. A failure is remembered per ORT version
// (not a download failure: that is retried on the next load).
import { NUTRITION } from '../constants'

const T = NUTRITION.ORT

// ORT's loader + .wasm are served from public/ort (scripts/copy-food-models.mjs), never bundled: a bundled
// loader makes ORT's pthread workers load the whole app bundle ("document is not defined" in production).
export const ORT_FILES = {
  wasm: 'ort-wasm-simd-threaded.jsep.wasm',
  mjs: 'ort-wasm-simd-threaded.jsep.mjs',
  probeOrt: 'ort.webgpu.min.mjs',          // ORT build with an external loader, used only by the probe
}

/** wasmPaths for ORT: absolute URLs of the loader and the .wasm under <origin>/ort/. */
export function ortPaths(origin, base = '/ort/') {
  const u = (f) => new URL(base + f, origin).href
  return { wasm: u(ORT_FILES.wasm), mjs: u(ORT_FILES.mjs) }
}

export const failKey = (version) => `${T.FAIL_KEY}:${version || '?'}`

/** Threads wanted before the probe: 1 without cross-origin isolation or after a remembered failure. */
export function wantedThreads({ isolated, cores, failedBefore }) {
  if (!isolated || failedBefore) return 1
  return Math.max(1, Math.min(T.MAX_THREADS, Number(cores) || 1))
}

/** Final choice: threads only if the probe started them; otherwise 1 thread (and why). */
export function chooseThreads({ isolated, cores, failedBefore, probe }) {
  const want = wantedThreads({ isolated, cores, failedBefore })
  if (want === 1) return { threads: 1, reason: !isolated ? 'not cross-origin isolated' : failedBefore ? 'threads failed before on this device' : 'one core', probed: false }
  if (probe?.ok) return { threads: want, reason: 'probe ok', probed: true }
  const error = probe?.error || 'no answer'
  // a download failure (offline, flaky network) says nothing about threads: 1 thread now, probe again next time
  const remember = !NETWORK_ERROR.test(error)
  return { threads: 1, reason: `threaded start failed: ${error}`, probed: true, failed: true, remember }
}

const NETWORK_ERROR = /Failed to fetch|NetworkError|Load failed|ERR_INTERNET|ERR_NETWORK/i

// Smallest valid ONNX model: y = Identity(x), x float[1], opset 13 (hand-encoded protobuf, 63 bytes).
export const TINY_ONNX = new Uint8Array([
  0x08, 0x07,                                                         // ir_version 7
  0x3a, 0x37,                                                         // graph (55 bytes)
  0x0a, 0x10, 0x0a, 0x01, 0x78, 0x12, 0x01, 0x79, 0x22, 0x08,         //   node x → y, op_type
  0x49, 0x64, 0x65, 0x6e, 0x74, 0x69, 0x74, 0x79,                     //     "Identity"
  0x12, 0x01, 0x67,                                                   //   name "g"
  0x5a, 0x0f, 0x0a, 0x01, 0x78, 0x12, 0x0a, 0x0a, 0x08, 0x08, 0x01, 0x12, 0x04, 0x0a, 0x02, 0x08, 0x01, // input x float[1]
  0x62, 0x0f, 0x0a, 0x01, 0x79, 0x12, 0x0a, 0x0a, 0x08, 0x08, 0x01, 0x12, 0x04, 0x0a, 0x02, 0x08, 0x01, // output y float[1]
  0x42, 0x02, 0x10, 0x0d,                                             // opset_import version 13
])

/**
 * Source of the probe worker (a module worker from a Blob, so no bundler touches it): imports the external
 * ORT build, starts it with `threads` threads and the app's own loader + .wasm, runs TINY_ONNX once.
 * Posts { ok: true, ms } or { ok: false, error }.
 */
export function probeWorkerSource({ ortUrl, paths, threads }) {
  return `
const t0 = performance.now()
try {
  const ort = await import(${JSON.stringify(ortUrl)})
  ort.env.wasm.wasmPaths = ${JSON.stringify(paths)}
  ort.env.wasm.numThreads = ${Number(threads)}
  ort.env.wasm.proxy = false
  const model = new Uint8Array(${JSON.stringify(Array.from(TINY_ONNX))})
  const s = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] })
  const out = await s.run({ x: new ort.Tensor('float32', new Float32Array([7]), [1]) })
  const ok = out.y && out.y.data[0] === 7
  postMessage(ok ? { ok: true, ms: Math.round(performance.now() - t0) } : { ok: false, error: 'wrong probe output' })
} catch (e) {
  postMessage({ ok: false, error: String(e && e.message || e).slice(0, 200) })
}
`
}
