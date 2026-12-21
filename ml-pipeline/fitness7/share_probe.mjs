// Mover-share distribution while moving: genuine selection vs wrong selection (real footage)
import { readFileSync } from 'node:fs'
import { calculateAllAngles } from '../../motionforge-frontend/src/utils/angleCalculator3D.js'
import { createMovementValidator } from '../../motionforge-frontend/src/utils/movementValidator.js'
const APP_KEY = { push_up: 'pushup', abs: 'dumbbell_side_bend', back: 'dumbbell_bent_over_row', squat: 'squat', bicep_curl: 'dumbbell_bicep_curl', shoulder: 'dumbbell_shoulder_press' }
const KEYS = Object.values(APP_KEY)
const BIN = new URL('./bin/', import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json', BIN), 'utf8'))
const pts = (buf, f, o) => Array.from({ length: 33 }, (_, j) => { const b = (f * 33 + j) * 8 + o; return { x: buf[b], y: buf[b + 1], z: buf[b + 2], visibility: buf[b + 3] } })
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(p * (s.length - 1))] : NaN }
const acc = {}
const vids = index.filter((v) => APP_KEY[v.exercise] && v.quality === 'good' && v.view !== 'user' && !(v.exercise === 'abs' && v.view !== 'front') && !(v.exercise === 'shoulder' && v.view === 'side'))
const sample = vids.filter((_, i) => i % 3 === 0)
for (const v of sample) {
  const raw = readFileSync(new URL(`${v.id}.bin`, BIN)); const buf = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  const frames = []
  for (let f = 0; f < v.frames; f++) { if (Number.isNaN(buf[f * 264])) continue; const img = pts(buf, f, 0); frames.push([calculateAllAngles(img, pts(buf, f, 4)), img.map((p) => p.visibility), f * 1000 / v.fps]) }
  for (const sel of KEYS) {
    const val = createMovementValidator(sel)
    const k = `${sel}|${APP_KEY[v.exercise] === sel ? 'GENUINE' : 'wrong'}`
    acc[k] ??= { share: [], prog: 0, n: 0, motion: [] }
    for (const [a, vis, t] of frames) { const o = val.onFrame(a, vis, t); if (o.status !== 'ok' || o.motion < 30) continue; acc[k].share.push(o.moverShare); acc[k].motion.push(o.motion); acc[k].n++; if (o.progressing) acc[k].prog++ }
  }
}
for (const [k, a] of Object.entries(acc).sort()) console.log(k.padEnd(36), 'moving frames', String(a.n).padStart(6), 'share p10/p25/p50', [0.1, 0.25, 0.5].map((p) => q(a.share, p).toFixed(2)).join('/'), 'progressing', (a.prog / Math.max(1, a.n) * 100).toFixed(0) + '%', 'motion p50', q(a.motion, .5).toFixed(0))
