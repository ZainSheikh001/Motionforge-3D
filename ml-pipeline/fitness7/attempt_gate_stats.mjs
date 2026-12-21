// Data for the per-exercise rep-attempt gates: for every rep the app's validator emits on real
// footage (good AND bad form, every view), the gate field's value over the second half of the
// rep (mover progress ≥ 0.5) — so a gate never drops a real rep (good or bad form):
//   squat     hip drop from the rep's start          (min over the half)   → gate min
//   curl      |upper-arm flexion − start| per arm     (min over the half)   → gate max
//   push-up   trunk incline (prone)                   (max over the half)   → gate min
//   row       trunk incline (hinged)                  (max over the half)   → gate min
//   side bend shoulder facing ratio                   (max over the half)   → gate min
//   node --import ./esm-loader.mjs attempt_gate_stats.mjs
import { readFileSync } from 'node:fs'
import { calculateAllAngles } from '../../motionforge-frontend/src/utils/angleCalculator3D.js'
import { createMovementValidator } from '../../motionforge-frontend/src/utils/movementValidator.js'
import { MOVEMENT_SPECS } from '../../motionforge-frontend/src/utils/movementSpecs.js'

const BIN = new URL('./bin/', import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json', BIN), 'utf8'))
const APP = { squat: 'squat', bicep_curl: 'dumbbell_bicep_curl', push_up: 'pushup', back: 'dumbbell_bent_over_row', abs: 'dumbbell_side_bend' }
const pts = (buf, f, o) => Array.from({ length: 33 }, (_, j) => { const b = (f * 33 + j) * 8 + o; return { x: buf[b], y: buf[b + 1], z: buf[b + 2], visibility: buf[b + 3] } })
const GATE = {
  squat: { field: 'avgHipAngle', kind: 'drop', best: Math.max },
  dumbbell_bicep_curl: { field: '{s}ShoulderFlexionDeg', kind: 'absdelta', best: Math.min },
  pushup: { field: 'trunkInclineDeg', kind: 'value', best: Math.max },
  dumbbell_bent_over_row: { field: 'trunkInclineDeg', kind: 'value', best: Math.max },
  dumbbell_side_bend: { field: 'shoulderFacingRatio', kind: 'value', best: Math.max },
}
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN }

const out = {}
for (const v of index) {
  const app = APP[v.exercise]
  if (!app || v.view === 'user') continue
  const spec = MOVEMENT_SPECS[app]
  if (spec.views && !spec.views.includes(v.view)) continue
  const raw = readFileSync(new URL(`${v.id}.bin`, BIN))
  const buf = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  const val = createMovementValidator(app)
  const frames = []
  const events = []
  for (let f = 0; f < v.frames; f++) {
    const t = f * 1000 / v.fps
    if (Number.isNaN(buf[f * 264])) { frames.push(null); events.push(...val.onNoPose(t).repEvents); continue }
    const img = pts(buf, f, 0)
    const a = calculateAllAngles(img, pts(buf, f, 4))
    frames.push({ t, a })
    events.push(...val.onFrame(a, img.map((p) => p.visibility), t).repEvents)
  }
  events.push(...val.flush(frames.at(-1)?.t ?? 0))
  const g = GATE[app]
  for (const e of events) {
    const sides = e.side === 'both' ? ['left', 'right'] : [e.side === 'body' ? 'left' : e.side]
    const span = frames.filter((x) => x && x.t >= e.startT && x.t <= e.endT)
    if (span.length < 4) continue
    const read = (x, side) => x.a[g.field.replace('{s}', side)]
    let bestSide = null
    for (const side of sides) {
      const start = read(span[0], side)
      const mover = spec.mover.field.replace('{s}', side)
      const m0 = span[0].a[mover], mPeak = spec.mover.direction === 'decrease' ? Math.min(...span.map((x) => x.a[mover])) : Math.max(...span.map((x) => x.a[mover]))
      const half = span.filter((x) => Math.abs(x.a[mover] - m0) >= 0.5 * Math.abs(mPeak - m0))
      const vals = half.map((x) => read(x, side)).filter((n) => typeof n === 'number' && !Number.isNaN(n))
        .map((n) => g.kind === 'drop' ? start - n : g.kind === 'absdelta' ? Math.abs(n - start) : n)
      if (!vals.length) continue
      const b = g.best(...vals)
      bestSide = bestSide == null ? b : g.best(bestSide, b)
    }
    if (bestSide == null) continue
    const k = `${app}/${v.quality}`
    ;(out[k] ??= []).push(bestSide)
  }
}
for (const [k, xs] of Object.entries(out).sort()) {
  console.log(`${k.padEnd(34)} reps ${String(xs.length).padStart(4)}  p0.5 ${q(xs, 0.005).toFixed(2)}  p1 ${q(xs, 0.01).toFixed(2)}  p5 ${q(xs, 0.05).toFixed(2)}  p50 ${q(xs, 0.5).toFixed(2)}  p95 ${q(xs, 0.95).toFixed(2)}  p99 ${q(xs, 0.99).toFixed(2)}  p99.5 ${q(xs, 0.995).toFixed(2)}`)
}
