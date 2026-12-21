// Baseline: how the CURRENT classifier models label real video frames from inside reps
// (validator stage moving/bottom), per exercise and view. The app routes squat / curl /
// deadlift / hip thrust to the original 6-class image model and push-up / side bend / row to
// the extended 9-class model; this runs both on every exercise.
//   node --import ./esm-loader.mjs classifier_baseline.mjs
import { readFileSync } from 'node:fs'
import { calculateAllAngles } from '../../motionforge-frontend/src/utils/angleCalculator3D.js'
import { createMovementValidator } from '../../motionforge-frontend/src/utils/movementValidator.js'
import { _setModelForTesting, classifyExercise } from '../../motionforge-frontend/src/utils/exerciseClassifier.js'

const U = new URL('../../motionforge-frontend/src/utils/', import.meta.url)
const base = JSON.parse(readFileSync(new URL('exerciseClassifierModel.json', U), 'utf8'))
const ext = JSON.parse(readFileSync(new URL('exerciseClassifierModelExtended.json', U), 'utf8'))
const APP_KEY = { push_up: 'pushup', abs: 'dumbbell_side_bend', back: 'dumbbell_bent_over_row',
  squat: 'squat', bicep_curl: 'dumbbell_bicep_curl', deadlift: 'deadlift', hip_thrust: 'hip_thrust' }
const BIN = new URL('./bin/', import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json', BIN), 'utf8'))
const pts = (buf, f, o) => Array.from({ length: 33 }, (_, j) => { const b = (f * 33 + j) * 8 + o; return { x: buf[b], y: buf[b + 1], z: buf[b + 2], visibility: buf[b + 3] } })

const tally = {}
for (const v of index.filter((x) => APP_KEY[x.exercise] && !String(x.subject).startsWith('U'))) {
  const ex = APP_KEY[v.exercise]
  const raw = readFileSync(new URL(`${v.id}.bin`, BIN)); const buf = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  const val = createMovementValidator(ex)
  for (let f = 0; f < v.frames; f++) {
    const t = f * 1000 / (v.fps || 15)
    if (Number.isNaN(buf[f * 264])) { val.onNoPose(t); continue }
    const img = pts(buf, f, 0); const a = calculateAllAngles(img, pts(buf, f, 4))
    const o = val.onFrame(a, img.map((p) => p.visibility), t)
    if (!Object.values(o.units).some((u) => u.stage === 'moving' || u.stage === 'bottom')) continue
    for (const [name, model] of [['original', base], ['extended', ext]]) {
      _setModelForTesting(model)
      const p = classifyExercise(a)
      if (!p) continue
      const k = `${name}|${v.exercise}|${v.view}`
      const tt = (tally[k] ??= { n: 0, hit: 0, labels: {} })
      tt.n++; tt.labels[p.label] = (tt.labels[p.label] ?? 0) + 1
      if (p.label === ex || (ex === 'pushup' && p.label === 'pushup')) tt.hit++
    }
  }
}
console.log('| Model | Exercise | View | In-rep frames | Correct | Top labels |\n|---|---|---|---|---|---|')
for (const [k, t] of Object.entries(tally).sort()) {
  const [m, e, view] = k.split('|')
  const top = Object.entries(t.labels).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([l, n]) => `${l} ${(100 * n / t.n).toFixed(0)}%`).join(', ')
  console.log(`| ${m} | ${e} | ${view} | ${t.n} | ${(100 * t.hit / t.n).toFixed(1)}% | ${top} |`)
}
