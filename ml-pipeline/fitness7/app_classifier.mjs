// The app's exercise classifier for Node tooling (fetch can't load the bundled JSON outside
// the browser).
//   appClassifier(selected) → (angles) => { label, confidence } | null
//   CLASSIFIER unset  the shipped model (utils/exerciseClassifierModel.json), as in the live app
//   CLASSIFIER=old    the retired two-model setup (ml-pipeline/archive/): the 6-class image model,
//                     or the 9-class extended model when push-up / side bend / row is selected
//   CLASSIFIER=cv     subject-held-out: the fold model (cv_models/, train_classifier_unified.py
//                     --folds) that never saw this subject — honest numbers for the dataset;
//                     subjects not in the training data (team clips) get the shipped model
//   CLASSIFIER=cv-other  same, with the experimental "other" class (train_classifier_unified.py --other)
//   CLASSIFIER=0      no classifier (like a failed model load)
import { readFileSync } from 'node:fs'
import { _setModelForTesting, classifyExercise } from '../../motionforge-frontend/src/utils/exerciseClassifier.js'

const cache = new Map()
const read = (u) => { if (!cache.has(u)) cache.set(u, JSON.parse(readFileSync(new URL(u, import.meta.url), 'utf8'))); return cache.get(u) }

function forest(model) {
  const walk = (n, x) => {
    if (n.leaf) return n.votes
    const v = x[n.f]
    if (v == null || Number.isNaN(v)) { const l = walk(n.l, x), r = walk(n.r, x); return l.map((lv, i) => (lv + r[i]) / 2) }
    return walk(v <= n.t ? n.l : n.r, x)
  }
  return (angles) => {
    const x = model.features.map((f) => (typeof angles[f] === 'number' && !Number.isNaN(angles[f]) ? angles[f] : model.medians[f]))
    const tot = new Array(model.classes.length).fill(0)
    for (const t of model.trees) { const v = walk(t, x); const s = v.reduce((a, b) => a + b, 0) || 1; v.forEach((q, i) => { tot[i] += q / s }) }
    const sum = tot.reduce((a, b) => a + b, 0) || 1
    let b = 0; for (let i = 1; i < tot.length; i++) if (tot[i] > tot[b]) b = i
    return { label: model.classes[b], confidence: tot[b] / sum }
  }
}

let shipped = null
export function appClassifier(selected, subject = null) {
  const mode = process.env.CLASSIFIER
  if (mode === '0') return null
  if (mode === 'cv' || mode === 'cv-other') {
    const dir = mode === 'cv' ? './cv_models' : './other/cv_models'
    const k = read(`${dir}/folds.json`)[String(subject)]
    if (k != null) {
      const key = `${dir}/fold${k}`
      if (!cache.has(key)) cache.set(key, forest(read(`${dir}/fold${k}.json`)))
      return cache.get(key)
    }
    if (mode === 'cv-other') {
      if (!cache.has('other')) cache.set('other', forest(read('./other/exerciseClassifierModel.json')))
      return cache.get('other')
    }
  }
  if (mode === 'old') {
    const ext = ['pushup', 'dumbbell_side_bend', 'dumbbell_bent_over_row'].includes(selected)
    const key = ext ? 'ext' : 'base'
    if (!cache.has(key)) cache.set(key, forest(read(ext ? '../archive/exerciseClassifierModelExtended_image6+video3.json' : '../archive/exerciseClassifierModel_image6.json')))
    return cache.get(key)
  }
  if (!shipped) { _setModelForTesting(read('../../motionforge-frontend/src/utils/exerciseClassifierModel.json')); shipped = classifyExercise }
  return shipped
}
