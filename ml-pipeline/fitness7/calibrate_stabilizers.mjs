// Per-rep calibration of stabilizer limits on GOOD-form footage, using the validator's own
// rep semantics: for every stabilizer, the worst exceedance per rep (1.0 = at the current
// limit). Prints the limit that keeps 99% of good reps within it, plus how often the current
// limit would reject good reps and catch bad ones.
//   node --import ./esm-loader.mjs calibrate_stabilizers.mjs
import { readFileSync } from 'node:fs'
import { calculateAllAngles } from '../../motionforge-frontend/src/utils/angleCalculator3D.js'
import { createMovementValidator } from '../../motionforge-frontend/src/utils/movementValidator.js'
import { MOVEMENT_SPECS } from '../../motionforge-frontend/src/utils/movementSpecs.js'
import { MOVEMENT as M } from '../../motionforge-frontend/src/utils/constants.js'

const APP_KEY = { push_up: 'pushup', abs: 'dumbbell_side_bend', back: 'dumbbell_bent_over_row', squat: 'squat', bicep_curl: 'dumbbell_bicep_curl', deadlift: 'deadlift', hip_thrust: 'hip_thrust',
  shoulder: 'dumbbell_shoulder_press' }   // shoulder press added 2026-12-05 (front / 45° only)
const BIN = new URL('./bin/', import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json', BIN), 'utf8'))
const pts = (buf, f, o) => Array.from({ length: 33 }, (_, j) => { const b = (f * 33 + j) * 8 + o; return { x: buf[b], y: buf[b + 1], z: buf[b + 2], visibility: buf[b + 3] } })
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : NaN }

const per = {}
const forb = {}
for (const v of index) {
  const ex = APP_KEY[v.exercise]
  if (!ex || v.view === 'user' || (ex === 'dumbbell_side_bend' && v.view !== 'front')) continue
  if (ex === 'dumbbell_shoulder_press' && v.view === 'side') continue      // judged front / 45° only
  const raw = readFileSync(new URL(`${v.id}.bin`, BIN)); const buf = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  const val = createMovementValidator(ex); const events = []
  for (let f = 0; f < v.frames; f++) {
    const t = f * 1000 / (v.fps || 15)
    if (Number.isNaN(buf[f * 264])) { events.push(...val.onNoPose(t).repEvents); continue }
    const img = pts(buf, f, 0)
    events.push(...val.onFrame(calculateAllAngles(img, pts(buf, f, 4)), img.map((p) => p.visibility), t).repEvents)
  }
  events.push(...val.flush(1e12))
  for (const e of events) {
    if (e.reasons?.includes('partial_range')) continue          // judge form only on full reps
    if (e.reasons?.includes('different_movement')) { const k = `${ex}|FORBIDDEN:${e.errors.filter((x) => !(MOVEMENT_SPECS[ex].stabilizers.some((s) => s.id === x))).join('+')}`; (forb[k] ??= { good: 0, bad: 0 })[v.quality === 'bad' ? 'bad' : 'good']++ }
    for (const [id, st] of Object.entries(e.stab ?? {})) {
      const k = `${ex}|${id}`; per[k] ??= { good: [], bad: [] }
      per[k][v.quality === 'bad' ? 'bad' : 'good'].push(st)
    }
  }
}
const fails = (st) => st.off > 1 - M.STAB_HOLD_FRACTION || st.e > M.STAB_WORST_MULT
console.log('exercise|stabilizer'.padEnd(46), 'reps', 'good-fail', 'bad-fail', 'p97e', 'p99e', 'current', 'suggested(p99)')
for (const [k, { good, bad }] of Object.entries(per).sort()) {
  const [ex, id] = k.split('|'); const s = MOVEMENT_SPECS[ex].stabilizers.find((x) => x.id === id)
  const p99 = q(good.map((x) => x.e), 0.99), p97 = q(good.map((x) => x.e), 0.97)
  const L = s.limit
  const sug = p99 <= 1 ? L : ['delta', 'rise', 'drop'].includes(s.mode) ? L * p99 : s.mode === 'max' ? L + (p99 - 1) * Math.abs(L) : L - (p99 - 1) * Math.abs(L)
  const gf = good.filter(fails).length / Math.max(1, good.length), bf = bad.filter(fails).length / Math.max(1, bad.length)
  console.log(k.padEnd(46), String(good.length).padStart(4), (gf * 100).toFixed(1).padStart(8) + '%', bad.length ? (bf * 100).toFixed(1).padStart(7) + '%' : '      —', p97.toFixed(2).padStart(5), p99.toFixed(2).padStart(5), String(L).padStart(8), (+sug.toFixed(3)).toString().padStart(8))
}
console.log('\nforbidden patterns firing on full reps (good / bad videos):')
for (const [k, v] of Object.entries(forb).sort()) console.log('  ', k.padEnd(60), v.good, '/', v.bad)
