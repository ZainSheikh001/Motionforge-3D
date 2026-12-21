// Food models in the browser (photos never leave the device):
//   detector    YOLOv8n-seg ONNX (onnxruntime-web)            → food regions + coins
//   classifier  WebGPU → SigLIP 4-bit, otherwise CLIP 4-bit (Transformers.js) + linear head → top-3 dish
// Files come from the hosts listed in utils/nutrition/modelManifest.json (our detector + heads: Supabase
// Storage, public bucket food-models/<version>/; encoders: Hugging Face, pinned commit). Each file is
// downloaded ONCE, checked against its SHA-256 and kept in the Cache API (NUTRITION.MODEL_CACHE), so later
// visits — and offline use — read it from the cache; Transformers.js reads the same cache (env.customCache).
// VITE_FOOD_MODEL_BASE=/models/food/ uses local copies of our files (development before they are hosted).
// The backend choice is remembered so later loads use the same, already cached model.
import * as ort from 'onnxruntime-web/webgpu'
import { NUTRITION } from '../utils/constants'
import { decode, letterbox, toOriginal } from '../utils/nutrition/yoloSeg'
import { classify } from '../utils/nutrition/classifierHead'
import { mergeRegions } from '../utils/nutrition/regionMerge'
import { classInfo } from '../utils/nutrition/catalog'
import { findPlate, foodMaskForImage, toGray } from '../utils/nutrition/plateDetect'
import { createModelStore } from '../utils/nutrition/modelStore'
import MANIFEST from '../utils/nutrition/modelManifest.json'
import { ortPaths } from '../utils/nutrition/ortThreads'
import { decideOrtThreads, rememberThreadFailure } from './ortThreadProbe'

const D = NUTRITION.DETECTOR
const C = NUTRITION.CLASSIFIER
// ORT's .wasm AND its JS loader (.mjs) ship with the app in public/ort (copied from node_modules by
// scripts/copy-food-models.mjs), for the detector and the Transformers.js encoders alike. The loader must not
// come from the app bundle: ORT's pthread workers load the loader's own URL, and a bundled loader means they
// load the whole app ("document is not defined", production builds only). Threads: hooks/ortThreadProbe.js.
const ortVersion = () => ort.env.versions?.web

let loading = null
let models = null
let threadsUsed = 1

/** Manifest entry of one of our files, with the base URL overridable for development. */
function ownFile(key) {
  const f = MANIFEST.files[key]
  const base = import.meta.env?.VITE_FOOD_MODEL_BASE
  return base ? { ...f, url: base + f.file } : f
}

async function hasWebGPU() {
  try {
    if (!('gpu' in navigator)) return false
    return !!(await navigator.gpu.requestAdapter())
  } catch { return false }
}

/** 'webgpu' | 'wasm' — remembered after the first choice; falls back if WebGPU went away. */
export async function pickBackend() {
  const gpu = await hasWebGPU()
  let saved = null
  try { saved = window.localStorage.getItem(C.CHOICE_KEY) } catch { /* private mode */ }
  const choice = saved === 'wasm' || (saved === 'webgpu' && gpu) ? saved : gpu ? 'webgpu' : 'wasm'
  try { window.localStorage.setItem(C.CHOICE_KEY, choice) } catch { /* ignore */ }
  return choice
}

/**
 * Load everything once. onProgress({ phase, loaded, total, backend, encoder }) — bytes over all files
 * (the total comes from the manifest, so the bar is right from the start).
 */
export function loadFoodModels(onProgress = () => {}) {
  if (models) return Promise.resolve(models)
  if (loading) return loading
  loading = (async () => {
    const backend = await pickBackend()
    const cfg = backend === 'webgpu' ? C.WEBGPU : C.WASM
    const enc = MANIFEST.encoders[cfg.encoder]
    const need = [ownFile('detector'), ownFile(cfg.encoder === 'clip' ? 'head_clip' : 'head_siglip'), ...enc.files]
    const total = need.reduce((s, f) => s + f.size, 0)
    const got = {}
    const report = (phase) => onProgress({ phase, backend, encoder: cfg.encoder, loaded: Object.values(got).reduce((s, x) => s + x, 0), total })
    let cache = null
    try { cache = await caches.open(NUTRITION.MODEL_CACHE) } catch { /* no Cache API (private mode): download each visit */ }
    const store = createModelStore({ cache })
    // download + verify every file first (the encoder files land in the cache Transformers.js reads)
    const bytes = {}
    for (const f of need) bytes[f.url] = await store.get(f, (l) => { got[f.url] = l; report('download') })
    report('starting')
    const paths = ortPaths(location.origin)
    const { threads } = await decideOrtThreads(ortVersion())
    threadsUsed = threads
    ort.env.wasm.wasmPaths = paths
    ort.env.wasm.numThreads = threads
    const providers = backend === 'webgpu' ? ['webgpu', 'wasm'] : ['wasm']
    const detector = await ort.InferenceSession.create(bytes[need[0].url], { executionProviders: providers })
    const head = JSON.parse(new TextDecoder().decode(bytes[need[1].url]))
    const tf = await import('@huggingface/transformers')
    tf.env.allowLocalModels = false
    tf.env.allowRemoteModels = true          // URLs only; the files themselves come from the verified cache
    tf.env.useBrowserCache = false
    tf.env.useCustomCache = true
    tf.env.customCache = {
      match: async (key) => (cache ? cache.match(typeof key === 'string' ? key : key.url) : undefined),
      put: async () => {},                   // never cache an unverified copy
    }
    tf.env.backends.onnx.wasm.wasmPaths = paths
    tf.env.backends.onnx.wasm.numThreads = threads
    const opts = { revision: enc.revision }
    const processor = await tf.AutoProcessor.from_pretrained(enc.repo, opts)
    const Model = cfg.encoder === 'clip' ? tf.CLIPVisionModelWithProjection : tf.SiglipVisionModel
    const encoder = await Model.from_pretrained(enc.repo, { ...opts, dtype: C.DTYPE, device: cfg.device })
    report('ready')
    models = { backend, cfg, detector, head, processor, encoder, RawImage: tf.RawImage, version: MANIFEST.version, threads }
    return models
  })().catch((err) => {
    loading = null
    const msg = String(err?.message || err)
    // ORT keeps a failed start for the rest of the page: remember it, so the next load (after a reload) uses 1 thread
    if (threadsUsed > 1 && !/SHA-256|size|HTTP 4\d\d|Failed to fetch|NetworkError/i.test(msg)) {
      rememberThreadFailure(ortVersion())
      console.warn(`[food models] start failed with ${threadsUsed} threads; the next load uses 1 thread:`, msg)
      throw new Error(`Couldn't start the food models with several threads. Reload the page: they will start with one thread. (${msg})`)
    }
    throw new Error(/SHA-256|size/.test(msg) ? `A food model file failed its integrity check and was refused: ${msg}`
      : /HTTP 4\d\d|Failed to fetch|NetworkError/i.test(msg) ? `Couldn't download the food models (check the connection, or the model host): ${msg}`
      : `Couldn't load the food models: ${msg}`)
  })
  return loading
}

export const foodModelsLoaded = () => !!models

function letterboxTensor(img) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height
  const lb = letterbox(w, h)
  const cv = document.createElement('canvas')
  cv.width = D.INPUT; cv.height = D.INPUT
  const cx = cv.getContext('2d', { willReadFrequently: true })
  cx.fillStyle = 'rgb(114,114,114)'
  cx.fillRect(0, 0, D.INPUT, D.INPUT)
  cx.drawImage(img, lb.left, lb.top, lb.nw, lb.nh)
  const px = cx.getImageData(0, 0, D.INPUT, D.INPUT).data
  const n = D.INPUT * D.INPUT
  const a = new Float32Array(3 * n)
  for (let p = 0; p < n; p++) { a[p] = px[4 * p] / 255; a[n + p] = px[4 * p + 1] / 255; a[2 * n + p] = px[4 * p + 2] / 255 }
  return { tensor: new ort.Tensor('float32', a, [1, 3, D.INPUT, D.INPUT]), lb, w, h }
}

function crop(img, box, w, h) {
  const x0 = Math.max(0, Math.floor(box[0])), y0 = Math.max(0, Math.floor(box[1]))
  const x1 = Math.min(w, Math.ceil(box[2])), y1 = Math.min(h, Math.ceil(box[3]))
  const cv = document.createElement('canvas')
  cv.width = Math.max(1, x1 - x0); cv.height = Math.max(1, y1 - y0)
  cv.getContext('2d').drawImage(img, x0, y0, cv.width, cv.height, 0, 0, cv.width, cv.height)
  return cv
}

/**
 * Detect → name (top-3 per region) → merge regions of one dish. The image stays in this tab.
 * → { regions (merged food regions), coins, scale (letterbox), timings, raw_food_regions }
 */
export async function analyzePhoto(img) {
  const m = await loadFoodModels()
  const t0 = performance.now()
  const { tensor, lb, w, h } = letterboxTensor(img)
  const out = await m.detector.run({ [m.detector.inputNames[0]]: tensor })
  const o0 = out[m.detector.outputNames[0]], o1 = out[m.detector.outputNames[1]]
  const d0 = o0.getData ? await o0.getData() : o0.data
  const d1 = o1.getData ? await o1.getData() : o1.data
  const regions = decode(d0, o0.dims[1], o0.dims[2], d1)
  const t1 = performance.now()
  const foods = regions.filter((r) => r.cls === 'food')
  const coins = regions.filter((r) => r.cls === 'reference')
  for (const r of foods) {
    const image = m.RawImage.fromCanvas(crop(img, toOriginal(r.box, lb), w, h))
    const inputs = await m.processor(image)
    const o = await m.encoder(inputs)
    const emb = (o.image_embeds ?? o.pooler_output).data
    r.top = classify(m.head, emb)
  }
  const t2 = performance.now()
  const { items, merges } = mergeRegions(foods, classInfo)
  // the plate under the food (classical CV on a small greyscale copy) — the ruler when there is no coin
  let plate = null
  if (items.length) {
    const W = Math.min(NUTRITION.PLATE.WORK_PX, Math.max(w, h)), k = W / Math.max(w, h)
    const gw = Math.round(w * k), gh = Math.round(h * k)
    const cv = document.createElement('canvas')
    cv.width = gw; cv.height = gh
    const cx = cv.getContext('2d', { willReadFrequently: true })
    cx.drawImage(img, 0, 0, gw, gh)
    const gray = toGray(cx.getImageData(0, 0, gw, gh).data, gw, gh)
    const p = findPlate(gray, foodMaskForImage(items, lb, w, h, gw, gh), gw, gh)
    plate = p.fail ? { found: false, reason: p.fail } : { found: true, across: p.across, tilt: p.tilt, shape: p.shape, method: p.method, workW: gw, origW: w }
  }
  const t3 = performance.now()
  return { regions: items, coins, scale: lb.scale, merges, raw_food_regions: foods.length, plate,
    timings: { detector_ms: Math.round(t1 - t0), classifier_ms: Math.round(t2 - t1), plate_ms: Math.round(t3 - t2) }, model_version: m.cfg.version, backend: m.backend }
}
