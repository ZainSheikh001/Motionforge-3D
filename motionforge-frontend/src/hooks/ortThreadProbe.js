// Decides how many threads onnxruntime-web may use for the food models (see utils/nutrition/ortThreads.js).
// Runs a threaded ORT start in a throwaway worker first; if it fails or doesn't answer in
// NUTRITION.ORT.PROBE_TIMEOUT_MS, the models use 1 thread (logged, and remembered for this ORT version unless it was a download failure).
import { NUTRITION } from '../utils/constants'
import { ORT_FILES, chooseThreads, failKey, ortPaths, probeWorkerSource, wantedThreads } from '../utils/nutrition/ortThreads'

function readFail(version) {
  try { return window.localStorage.getItem(failKey(version)) === '1' } catch { return false }
}
function writeFail(version) {
  try { window.localStorage.setItem(failKey(version), '1') } catch { /* private mode */ }
}

/** Runs the probe worker → { ok, ms } | { ok: false, error }. Never throws. */
export function runThreadProbe({ origin, threads, timeoutMs = NUTRITION.ORT.PROBE_TIMEOUT_MS }) {
  return new Promise((resolve) => {
    let worker = null, url = null, timer = null
    const done = (r) => {
      clearTimeout(timer)
      try { worker?.terminate() } catch { /* ignore */ }
      if (url) URL.revokeObjectURL(url)
      resolve(r)
    }
    try {
      const src = probeWorkerSource({ ortUrl: new URL('/ort/' + ORT_FILES.probeOrt, origin).href, paths: ortPaths(origin), threads })
      url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }))
      worker = new Worker(url, { type: 'module' })
      worker.onmessage = (e) => done(e.data && typeof e.data === 'object' ? e.data : { ok: false, error: 'bad probe message' })
      worker.onerror = (e) => { e.preventDefault?.(); done({ ok: false, error: e.message || 'probe worker error' }) }
      timer = setTimeout(() => done({ ok: false, error: `no answer in ${timeoutMs} ms` }), timeoutMs)
    } catch (e) {
      done({ ok: false, error: String(e?.message || e) })
    }
  })
}

let decided = null

/** { threads, reason, probed } — once per page; ortVersion keys the remembered failure. */
export function decideOrtThreads(ortVersion) {
  if (decided) return decided
  decided = (async () => {
    const isolated = !!self.crossOriginIsolated
    const cores = navigator.hardwareConcurrency || 1
    const failedBefore = readFail(ortVersion)
    const probe = wantedThreads({ isolated, cores, failedBefore }) > 1
      ? await runThreadProbe({ origin: location.origin, threads: wantedThreads({ isolated, cores, failedBefore }) })
      : null
    const c = chooseThreads({ isolated, cores, failedBefore, probe })
    if (c.failed) {
      if (c.remember) writeFail(ortVersion)
      console.warn(`[food models] multi-threaded onnxruntime didn't start (${c.reason}); using 1 thread`)
    } else {
      console.info(`[food models] onnxruntime threads: ${c.threads} (${c.reason}${probe?.ms != null ? `, probe ${probe.ms} ms` : ''})`)
    }
    return c
  })()
  return decided
}

/** Called when the real models fail to start WITH threads: the next load uses 1 thread. */
export function rememberThreadFailure(ortVersion) { writeFail(ortVersion); decided = null }
