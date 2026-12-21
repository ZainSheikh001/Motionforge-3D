// Why are good reps rejected as partial_range? (end not reached / small ROM / travel)
import { readFileSync } from 'node:fs'
import { calculateAllAngles } from '../../motionforge-frontend/src/utils/angleCalculator3D.js'
import { createMovementValidator } from '../../motionforge-frontend/src/utils/movementValidator.js'
const APP_KEY = { push_up: 'pushup', abs: 'dumbbell_side_bend', back: 'dumbbell_bent_over_row', squat: 'squat', bicep_curl: 'dumbbell_bicep_curl' }
const BIN = new URL('./bin/', import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json', BIN), 'utf8'))
const pts = (buf, f, o) => Array.from({ length: 33 }, (_, j) => { const b = (f * 33 + j) * 8 + o; return { x: buf[b], y: buf[b + 1], z: buf[b + 2], visibility: buf[b + 3] } })
const want = process.argv[2]
const agg = {}
for (const v of index) {
  if (v.exercise !== want || v.quality !== 'good' || v.view === 'user' || (want === 'abs' && v.view !== 'front')) continue
  const raw = readFileSync(new URL(`${v.id}.bin`, BIN)); const buf = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  const val = createMovementValidator(APP_KEY[want]); const ev = []
  for (let f = 0; f < v.frames; f++) { const t = f * 1000 / v.fps; if (Number.isNaN(buf[f * 264])) continue; const img = pts(buf, f, 0)
    ev.push(...val.onFrame(calculateAllAngles(img, pts(buf, f, 4)), img.map((p) => p.visibility), t).repEvents) }
  ev.push(...val.flush(1e12))
  for (const e of ev) if (e.reasons?.includes('partial_range')) {
    const k = !e.reachedEnd ? 'end not reached' : e.travelFails?.length ? 'travel: ' + e.travelFails.map((x) => x.split(':')[0]).join('+') : 'small rom / personal'
    ;(agg[k] ??= []).push(`${v.view}:${e.side}:${e.startValue}->${e.peak}${e.travelFails?.length ? ' ' + e.travelFails.join(',') : ''}`)
  }
}
for (const [k, xs] of Object.entries(agg)) console.log(k, xs.length, xs.slice(0, 8).join(' | '))
