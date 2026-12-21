// Real-footage mid-session switching: joins two good-form videos of the SAME subject and
// camera view (exercise A, then exercise B) and runs the app's movement session with A
// selected. Measures: flagged within 4 s of the switch, named correctly, reps counted after.
//   node --import ./esm-loader.mjs validate_switch.mjs   → switch_validation.json
import { readFileSync, writeFileSync } from 'node:fs'
import { calculateAllAngles } from '../../motionforge-frontend/src/utils/angleCalculator3D.js'
import { createMovementSession } from '../../motionforge-frontend/src/utils/movementSession.js'
import { appClassifier } from './app_classifier.mjs'


const APP_KEY = { push_up: 'pushup', abs: 'dumbbell_side_bend', back: 'dumbbell_bent_over_row', squat: 'squat', bicep_curl: 'dumbbell_bicep_curl' }
const BIN = new URL('./bin/', import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json', BIN), 'utf8'))
const pts = (buf, f, o) => Array.from({ length: 33 }, (_, j) => { const b = (f * 33 + j) * 8 + o; return { x: buf[b], y: buf[b + 1], z: buf[b + 2], visibility: buf[b + 3] } })

function frames(v, t0) {
  const raw = readFileSync(new URL(`${v.id}.bin`, BIN)); const buf = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  const out = []
  for (let f = 0; f < v.frames; f++) {
    const t = t0 + f * 1000 / (v.fps || 15)
    if (Number.isNaN(buf[f * 264])) { out.push({ t, a: null }); continue }
    const img = pts(buf, f, 0)
    out.push({ t, a: calculateAllAngles(img, pts(buf, f, 4)), vis: img.map((p) => p.visibility) })
  }
  return out
}

const ONLY = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null   // e.g. ONLY=squat,bicep_curl (selected exercise)
const good = index.filter((v) => APP_KEY[v.exercise] && v.quality === 'good' && v.view !== 'user')
const byKey = new Map(good.map((v) => [`${v.subject}|${v.view}|${v.exercise}`, v]))
const results = []
for (const a of good) {
  if (a.exercise === 'abs' && a.view !== 'front') continue
  if (ONLY && !ONLY.has(a.exercise)) continue
  for (const exB of Object.keys(APP_KEY)) {
    if (exB === a.exercise) continue
    const b = byKey.get(`${a.subject}|${a.view}|${exB}`)
    if (!b) continue
    const fa = frames(a, 0)
    const switchT = fa.at(-1).t + 1000 / (a.fps || 15)
    const fb = frames(b, switchT)
    const s = createMovementSession(APP_KEY[a.exercise], { classify: appClassifier(APP_KEY[a.exercise], a.subject) })
    let first = null, name = null, countedAfter = 0, countedBefore = 0
    for (const f of [...fa, ...fb]) {
      const fr = f.a ? s.onFrame(f.a, f.vis, f.t) : s.onNoPose(f.t)
      if (f.t >= switchT && fr.mismatch?.active) { first ??= f.t - switchT; name = fr.mismatch.name ?? name }
    }
    // final validity (reps revoked when a mismatch started count as not counted)
    for (const r of s.summary(fb.at(-1).t).reps) if (r.valid) { if (r.end_t > switchT + 500) countedAfter++; else countedBefore++ }
    results.push({ a: a.exercise, b: exB, view: a.view, subject: a.subject, delayMs: first, name, countedBefore, countedAfter, bReps: null })
  }
}
writeFileSync(new URL('./switch_validation.json', import.meta.url), JSON.stringify(results))
const n = results.length
const hit = results.filter((r) => r.delayMs != null && r.delayMs <= 4000).length
const any = results.filter((r) => r.delayMs != null).length
const named = results.filter((r) => r.name && APP_KEY[r.b] === r.name).length
console.log(`real-footage switches: ${n} | flagged ≤4 s ${hit} (${(100 * hit / n).toFixed(1)}%) | flagged at all ${any} (${(100 * any / n).toFixed(1)}%) | named correctly ${named} (${(100 * named / n).toFixed(1)}%)`)
const pairs = {}
for (const r of results) { const k = `${r.a}→${r.b}`; (pairs[k] ??= []).push(r) }
for (const [k, rs] of Object.entries(pairs)) {
  const h = rs.filter((r) => r.delayMs != null && r.delayMs <= 4000).length
  const after = rs.reduce((s, r) => s + r.countedAfter, 0)
  console.log(`  ${k.padEnd(24)} n=${String(rs.length).padStart(3)}  ≤4 s ${(100 * h / rs.length).toFixed(0).padStart(3)}%  reps counted after switch ${after}`)
}
