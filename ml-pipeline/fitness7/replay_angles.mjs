// Replays extracted landmarks through the app's REAL calculateAllAngles()
// (motionforge-frontend/src/utils/angleCalculator3D.js) and writes every numeric
// angle field per frame to angles.csv — the training features are therefore exactly
// what the browser computes live, not a Python approximation of it.
//
// Run: node --import ./esm-loader.mjs replay_angles.mjs

import { readFileSync, writeFileSync } from 'node:fs'
import { calculateAllAngles } from '../../motionforge-frontend/src/utils/angleCalculator3D.js'

const BIN = new URL('./bin/', import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json', BIN), 'utf8'))

const toPoints = (buf, frame, offset) => {
  const pts = new Array(33)
  for (let j = 0; j < 33; j++) {
    const b = (frame * 33 + j) * 8 + offset
    pts[j] = { x: buf[b], y: buf[b + 1], z: buf[b + 2], visibility: buf[b + 3] }
  }
  return pts
}

let fields = null
const lines = []
for (const v of index) {
  const raw = readFileSync(new URL(`${v.id}.bin`, BIN))
  const buf = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  for (let f = 0; f < v.frames; f++) {
    const found = !Number.isNaN(buf[f * 33 * 8])
    let angles = {}
    if (found) angles = calculateAllAngles(toPoints(buf, f, 0), toPoints(buf, f, 4))
    if (!fields && found) {
      fields = Object.keys(angles).filter((k) => typeof angles[k] === 'number' || angles[k] === null)
      lines.push(['id', 'frame', 'found', ...fields].join(','))
    }
    if (!fields) continue
    const vals = fields.map((k) => {
      const x = angles[k]
      return typeof x === 'number' && Number.isFinite(x) ? x.toFixed(3) : ''
    })
    lines.push([v.id, f, found ? 1 : 0, ...vals].join(','))
  }
}
writeFileSync(new URL('./angles.csv', import.meta.url), lines.join('\n'))
console.log(`${lines.length - 1} frames, ${fields.length} angle fields -> angles.csv`)
