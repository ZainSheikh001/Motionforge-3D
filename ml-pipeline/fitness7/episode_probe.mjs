import { readFileSync } from 'node:fs'
import { calculateAllAngles } from '../../motionforge-frontend/src/utils/angleCalculator3D.js'
import { createMovementSession } from '../../motionforge-frontend/src/utils/movementSession.js'
const APP_KEY = { push_up: 'pushup', abs: 'dumbbell_side_bend', back: 'dumbbell_bent_over_row' }
const BIN = new URL('./bin/', import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json', BIN), 'utf8'))
const pts = (buf, f, o) => Array.from({ length: 33 }, (_, j) => { const b = (f * 33 + j) * 8 + o; return { x: buf[b], y: buf[b + 1], z: buf[b + 2], visibility: buf[b + 3] } })
let shown = 0
for (const v of index) {
  if (v.exercise !== process.argv[2] || v.view === 'user' || (v.exercise === 'abs' && v.view !== 'front')) continue
  const raw = readFileSync(new URL(`${v.id}.bin`, BIN)); const buf = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  const s = createMovementSession(APP_KEY[v.exercise]); let prev = false; const eps = []
  for (let f = 0; f < v.frames; f++) {
    const t = f * 1000 / v.fps
    if (Number.isNaN(buf[f * 264])) { s.onNoPose(t); continue }
    const img = pts(buf, f, 0); const a = calculateAllAngles(img, pts(buf, f, 4))
    const fr = s.onFrame(a, img.map((p) => p.visibility), t)
    if (fr.mismatch.active && !prev) eps.push(`t=${(t / 1000).toFixed(1)}s/${(v.frames / v.fps).toFixed(0)}s valid=${fr.repCount} inc=${a.trunkInclineDeg.toFixed(0)} chest=${a.chestUpDeg.toFixed(0)} ${JSON.stringify(fr.mismatch.evidence)}`)
    prev = fr.mismatch.active
  }
  if (eps.length && shown++ < 8) console.log(v.id, v.quality, '\n   ' + eps.slice(0, 2).join('\n   '))
}
