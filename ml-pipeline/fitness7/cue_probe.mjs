// Live-cue noise on real footage: how often form cues and red joints appear on good-form
// videos (false cues) vs bad-form videos (sensitivity). Exercise selected = exercise performed.
//
//   node --import ./esm-loader.mjs cue_probe.mjs [label]
//   APP=<path to another motionforge-frontend copy> node ... cue_probe.mjs head   (compare versions)
//
// Per exercise × quality:
//   cues/min      form-cue episodes (a shown error key turning on) per minute in view
//   range/min     "go further" cues at the turnaround of a short rep (new in the real-time
//                 version; before, the same verdict only appeared as a rejection after the rep)
//   cue time      share of in-view time with at least one text cue shown
//   red/min       red-joint episodes (any stabilizer/forbidden joint turning 'off') per minute
//   flicker/min   red-joint episodes shorter than 100 ms per minute
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const APP = process.env.APP ? pathToFileURL(process.env.APP.replace(/\/?$/, '/')).href : new URL('../../motionforge-frontend/', import.meta.url).href
const { calculateAllAngles } = await import(new URL('src/utils/angleCalculator3D.js', APP))
const { createMovementValidator } = await import(new URL('src/utils/movementValidator.js', APP))

const APP_KEY = { push_up: 'pushup', abs: 'dumbbell_side_bend', back: 'dumbbell_bent_over_row',
  squat: 'squat', bicep_curl: 'dumbbell_bicep_curl', deadlift: 'deadlift', hip_thrust: 'hip_thrust' }
const BIN = new URL('./bin/', import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json', BIN), 'utf8'))
const pts = (buf, f, o) => Array.from({ length: 33 }, (_, j) => {
  const b = (f * 33 + j) * 8 + o
  return { x: buf[b], y: buf[b + 1], z: buf[b + 2], visibility: buf[b + 3] }
})

function run(v) {
  const ex = APP_KEY[v.exercise]
  const raw = readFileSync(new URL(`${v.id}.bin`, BIN))
  const buf = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  const val = createMovementValidator(ex)
  const dtMs = 1000 / (v.fps || 15)
  let inViewMs = 0, cueMs = 0, cueEps = 0, rangeEps = 0, redEps = 0, flickers = 0
  let prevKeys = new Set(), redOn = false, redSince = 0
  const byKey = {}
  for (let f = 0; f < v.frames; f++) {
    const t = f * dtMs
    if (Number.isNaN(buf[f * 264])) { val.onNoPose(t); prevKeys = new Set(); continue }
    const img = pts(buf, f, 0)
    const o = val.onFrame(calculateAllAngles(img, pts(buf, f, 4)), img.map((p) => p.visibility), t)
    if (o.status === 'missing' || o.status === 'wrong_view') { prevKeys = new Set(); continue }
    inViewMs += dtMs
    const keys = new Set((o.errors ?? []).map((e) => e.key))
    for (const k of keys) if (!prevKeys.has(k)) { if (k.startsWith('range')) rangeEps++; else cueEps++; const tag = `${k.replace(/_(left|right|body)$/, '')}${o.units && Object.values(o.units).some((u) => u.stage === 'ready') ? '@start' : ''}`; byKey[tag] = (byKey[tag] ?? 0) + 1 }
    if (keys.size) cueMs += dtMs
    prevKeys = keys
    const red = Object.values(o.jointStates ?? {}).includes('off')
    if (red && !redOn) { redEps++; redSince = t }
    if (!red && redOn && t - redSince < 100) flickers++
    redOn = red
  }
  return { ex: v.exercise, q: v.quality, inViewMs, cueMs, cueEps, rangeEps, redEps, flickers, byKey }
}

const rows = index.filter((v) => APP_KEY[v.exercise]).map(run)
const label = process.argv[2] ?? ''
console.log(`LIVE CUE NOISE ${label}\n`)
console.log('| Exercise | Form | Videos | Form cues/min | Range cues/min | Cue time | Red joints/min | Red flicker (<100 ms)/min |')
console.log('|---|---|---|---|---|---|---|---|')
for (const ex of Object.keys(APP_KEY)) {
  for (const q of ['good', 'bad']) {
    const rs = rows.filter((r) => r.ex === ex && r.q === q)
    if (!rs.length) continue
    const min = rs.reduce((s, r) => s + r.inViewMs, 0) / 60000
    const sum = (k) => rs.reduce((s, r) => s + r[k], 0)
    console.log(`| ${ex} | ${q} | ${rs.length} | ${(sum('cueEps') / min).toFixed(1)} | ${(sum('rangeEps') / min).toFixed(1)} | ${(100 * sum('cueMs') / (min * 60000)).toFixed(1)}% | ${(sum('redEps') / min).toFixed(1)} | ${(sum('flickers') / min).toFixed(1)} |`)
  }
}

if (process.env.BYKEY) {
  for (const ex of Object.keys(APP_KEY)) {
    const rs = rows.filter((r) => r.ex === ex && r.q === process.env.BYKEY)
    const agg = {}
    for (const r of rs) for (const [k, n] of Object.entries(r.byKey)) agg[k] = (agg[k] ?? 0) + n
    console.log(ex, Object.entries(agg).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ${n}`).join(' · '))
  }
}
