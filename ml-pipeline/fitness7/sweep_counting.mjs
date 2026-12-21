// Rep-count sweep over phase-band variants, using the REAL determinePhase + RepCounter.
// Each variant patches EXERCISE_DEFS[key].phases.<phase>.<field> = {target, tolerance}.
//
//   node --import ./esm-loader.mjs sweep_counting.mjs <datasetExercise> <variants.json>
// variants.json: { "name": { "open.avgElbowAngle": [target, tol], ... }, ... }
// → sweep_<exercise>.csv (id, variant, reps)

import { readFileSync, writeFileSync } from 'node:fs'
import { calculateAllAngles } from '../../motionforge-frontend/src/utils/angleCalculator3D.js'
import { EXERCISE_DEFS } from '../../motionforge-frontend/src/utils/exerciseDefinitions.js'
import { determinePhase, RepCounter } from '../../motionforge-frontend/src/utils/poseEngine.js'

const APP_KEY = { push_up: 'pushup', abs: 'dumbbell_side_bend', back: 'dumbbell_bent_over_row', squat: 'squat', bicep_curl: 'dumbbell_bicep_curl' }
const [, , ex, variantsPath] = process.argv
const variants = JSON.parse(readFileSync(variantsPath, 'utf8'))
const BIN = new URL('./bin/', import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json', BIN), 'utf8')).filter((v) => v.exercise === ex)
// DEF=<appKey> runs another exercise's definition over these videos (e.g. row on squats)
const base = EXERCISE_DEFS[process.env.DEF || APP_KEY[ex]]

const patched = (patch) => {
  const def = structuredClone(base)
  for (const [path, val] of Object.entries(patch)) {
    const [phase, field] = path.split('.')
    if (val === null) { delete def.phases[phase][field]; continue }
    def.phases[phase][field] = { ...(def.phases[phase][field] ?? {}), target: val[0], tolerance: val[1] }
  }
  return def
}
const defs = Object.entries(variants).map(([name, patch]) => [name, patched(patch)])

const rows = ['id,variant,reps,strict']
for (const v of index) {
  const raw = readFileSync(new URL(`${v.id}.bin`, BIN))
  const buf = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  const angles = []
  for (let f = 0; f < v.frames; f++) {
    if (Number.isNaN(buf[f * 264])) continue
    const pts = (o) => Array.from({ length: 33 }, (_, j) => {
      const b = (f * 33 + j) * 8 + o
      return { x: buf[b], y: buf[b + 1], z: buf[b + 2], visibility: buf[b + 3] }
    })
    angles.push(calculateAllAngles(pts(0), pts(4)))
  }
  for (const [name, def] of defs) {
    const c = new RepCounter(def.startPhase)
    const st = new RepCounter(def.startPhase, 6, { strictPhaseOnly: true })
    for (const a of angles) { const p = determinePhase(a, def).phase; c.update(p); c.update(p); st.update(p); st.update(p) }
    rows.push(`${v.id},${name},${c.count},${st.count}`)
  }
}
writeFileSync(new URL(`./sweep_${ex}.csv`, import.meta.url), rows.join('\n'))
console.log(`${index.length} videos x ${defs.length} variants -> sweep_${ex}.csv`)
