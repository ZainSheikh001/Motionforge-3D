/**
 * Lightweight Random Forest interpreter for the exercise classifier (one model, 7 classes —
 * exactly the selectable exercises). Trained offline by
 * ml-pipeline/fitness7/train_classifier_unified.py on features computed by this app's own
 * calculateAllAngles(), so the feature space matches exactly. One data source per class:
 * squat, curl, push-up, side bend, row from the Multi-View Raw Video Dataset of Seven Fitness
 * Exercises; deadlift and hip thrust from the Kaggle frame sequences (not in that dataset).
 * No ML runtime needed in the browser — a plain tree-walk over the exported JSON (features,
 * per-feature medians for imputing missing values, 50 trees).
 *
 * It only breaks ties / names the exercise in the wrong-exercise detector
 * (movementMismatch.js); it never flags a mismatch on its own.
 */

// Held-out accuracy (subject-grouped 5-fold CV, frames inside reps): squat 94%, curl 99%,
// push-up 99%, side bend 98% (front view), row 93%, deadlift 93%, hip thrust 98% — all ≥ 80%.
// 8-class model since 2026-12-05: + shoulder press 95% (front / 45°); squat 93%, curl 99%, push-up 99%, side bend
// 98%, row 92%, deadlift 93%, hip thrust 98% (ml-pipeline/fitness7/reports/shoulder_press/)
export const CLASSIFIER_SUPPORTED_EXERCISES = new Set([
  'squat', 'hip_thrust', 'dumbbell_bicep_curl', 'deadlift',
  'pushup', 'dumbbell_side_bend', 'dumbbell_bent_over_row', 'dumbbell_shoulder_press',
])

let cachedModel = null
let loadStarted = false
let modelPromise = null

// fetch() + Vite's asset-URL resolution, not a bundler JSON import — the import-attribute
// syntax (`with { type: 'json' }`) isn't guaranteed to behave the same in every browser.
// Failures are logged, never silently swallowed.
const MODEL_URL = new URL('./exerciseClassifierModel.json', import.meta.url)

function loadModel() {
  if (loadStarted) return modelPromise
  loadStarted = true
  modelPromise = fetch(MODEL_URL)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status} fetching classifier model`)
      return res.json()
    })
    .then((model) => { cachedModel = model })
    .catch((err) => {
      console.error('[exerciseClassifier] failed to load model — the wrong-exercise detector names exercises from movement evidence only:', err)
    })
  return modelPromise
}
if (typeof window !== 'undefined') loadModel()

/** Test/tooling hook — resolves once the model has finished loading (or failed to). */
export function whenClassifierReady() {
  return loadModel()
}

/** Unambiguous "did the model actually load" check — for the debug overlay. */
export function isClassifierModelLoaded() {
  return cachedModel !== null
}

/** Node tooling only: fetch() can't resolve a bundler asset URL outside the browser / Vite,
 *  so scripts read the JSON with fs and inject it here. Never called from app code. */
export function _setModelForTesting(model) {
  cachedModel = model
  loadStarted = true
}

function walk(node, featureVector) {
  if (node.leaf) return node.votes
  const v = featureVector[node.f]
  if (v == null || Number.isNaN(v)) {
    const l = walk(node.l, featureVector)
    const r = walk(node.r, featureVector)
    return l.map((lv, i) => (lv + r[i]) / 2)
  }
  return walk(v <= node.t ? node.l : node.r, featureVector)
}

/**
 * @param angles the object returned by calculateAllAngles()
 * @returns { label, confidence } or null if the model hasn't finished loading yet
 */
export function classifyExercise(angles) {
  const model = cachedModel
  if (!model || !angles) return null

  const featureVector = model.features.map((name) => {
    const v = angles[name]
    return typeof v === 'number' && !Number.isNaN(v) ? v : model.medians[name]
  })

  const totals = new Array(model.classes.length).fill(0)
  for (const tree of model.trees) {
    const votes = walk(tree, featureVector)
    const sum = votes.reduce((a, b) => a + b, 0) || 1
    votes.forEach((v, i) => { totals[i] += v / sum })
  }
  const totalSum = totals.reduce((a, b) => a + b, 0) || 1
  const probs = totals.map((t) => t / totalSum)

  let bestIdx = 0
  for (let i = 1; i < probs.length; i++) {
    if (probs[i] > probs[bestIdx]) bestIdx = i
  }
  return { label: model.classes[bestIdx], confidence: probs[bestIdx] }
}
