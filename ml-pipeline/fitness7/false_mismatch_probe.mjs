// False-mismatch probe: replays real squat footage (landmarks, never video) through the app's
// own pipeline — createMovementSession('squat', { classify }) exactly as LiveWorkoutPage wires
// it — and reports every wrong-exercise episode with what triggered it and what it was named,
// plus what the classifier says on deep-squat frames and where form errors fire (inside a rep
// or between reps). Optional synthetic setup (walking / turning in front of the camera) is
// prepended to check the motion gate.
//
//   node --import ../../motionforge-frontend/scripts/esm-loader.mjs false_mismatch_probe.mjs [view|all] [--setup]
import { readFileSync } from 'node:fs'
import { calculateAllAngles } from '../../motionforge-frontend/src/utils/angleCalculator3D.js'
import { createMovementSession } from '../../motionforge-frontend/src/utils/movementSession.js'
import { classifyExercise, _setModelForTesting } from '../../motionforge-frontend/src/utils/exerciseClassifier.js'

_setModelForTesting(JSON.parse(readFileSync(new URL('../../motionforge-frontend/src/utils/exerciseClassifierModel.json', import.meta.url), 'utf8')))
const BIN = new URL('./bin/', import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json', BIN), 'utf8'))
const pts = (buf, f, o) => Array.from({ length: 33 }, (_, j) => { const b = (f * 33 + j) * 8 + o; return { x: buf[b], y: buf[b + 1], z: buf[b + 2], visibility: buf[b + 3] } })
const viewArg = process.argv[2] ?? 'all'
const withSetup = process.argv.includes('--setup')

/** A clip's frames as { angles, vis } (null = no pose). */
function clipFrames(v) {
  const raw = readFileSync(new URL(`${v.id}.bin`, BIN))
  const buf = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  const out = []
  for (let f = 0; f < v.frames; f++) {
    if (Number.isNaN(buf[f * 264])) { out.push(null); continue }
    const img = pts(buf, f, 0)
    out.push({ angles: calculateAllAngles(img, pts(buf, f, 4)), vis: img.map((p) => p.visibility) })
  }
  return out
}

/** Setup: the clip's first standing frame, swayed and shifted like someone walking into place,
 *  adjusting and turning (upright, moving, no squat). */
function setupFrames(first, n) {
  const out = []
  for (let i = 0; i < n; i++) {
    const w = Math.sin(i / 3), a = { ...first.angles }
    for (const k of Object.keys(a)) if (typeof a[k] === 'number') {
      if (/Knee|Hip/.test(k)) a[k] += 12 * w                  // walking: knees / hips swing
      else if (/Elbow|Shoulder/.test(k)) a[k] += 18 * Math.sin(i / 2.2)
    }
    out.push({ angles: a, vis: first.vis })
  }
  return out
}

const totals = { clips: 0, clipsWithMismatch: 0, mismatchMs: 0, activeMs: 0, pushupNamedUpright: 0, deep: 0, deepPushup: 0,
  errIn: 0, errOut: 0, names: {}, triggers: {} }
for (const v of index) {
  if (v.exercise !== 'squat' || (viewArg !== 'all' && v.view !== viewArg)) continue
  let frames = clipFrames(v)
  const first = frames.find((f) => f && f.angles.avgKneeAngle > 160)
  if (withSetup && first) frames = [...setupFrames(first, Math.round(v.fps * 8)), ...frames]
  const s = createMovementSession('squat', { classify: classifyExercise })
  let prevActive = false, prevErr = new Set(), inRep = false, active = 0, o_last = null
  const eps = []
  for (let i = 0; i < frames.length; i++) {
    const t = i * 1000 / v.fps
    const fr = frames[i]
    if (!fr) { s.onNoPose(t); continue }
    const o = s.onFrame(fr.angles, fr.vis, t)
    o_last = o
    const deep = fr.angles.avgKneeAngle < 100
    if (deep) {
      totals.deep++
      if (classifyExercise(fr.angles)?.label === 'pushup') totals.deepPushup++
    }
    if (o.mismatch.active && !prevActive) {
      eps.push({ t, name: o.mismatch.name, ev: o.mismatch.evidence, inc: fr.angles.trunkInclineDeg })
    }
    if (o.mismatch.active) {
      active += 1000 / v.fps
      const ep = eps.at(-1)
      if (o.mismatch.name && ep) ep.name = o.mismatch.name
      if (o.mismatch.name === 'pushup' && fr.angles.trunkInclineDeg < 45) totals.pushupNamedUpright++
    }
    prevActive = o.mismatch.active
    inRep = ['moving', 'bottom'].includes(o.debug?.stage)
    const now = new Set(o.errors.filter((e) => e.key !== 'exercise_mismatch').map((e) => e.key))
    for (const k of now) if (!prevErr.has(k)) inRep ? totals.errIn++ : totals.errOut++
    prevErr = now
  }
  const end = (frames.length - 1) * 1000 / v.fps
  const summary = s.summary(end)
  const ms = s.mismatchMs(end)
  totals.clips++
  totals.mismatchMs += ms
  totals.activeMs += active
  if (eps.length) {
    totals.clipsWithMismatch++
    for (const e of eps) {
      totals.names[e.name ?? '(generic)'] = (totals.names[e.name ?? '(generic)'] ?? 0) + 1
    }
    console.log(`${v.id.padEnd(34)} valid=${o_last?.repCount ?? '?'} mismatch=${(ms / 1000).toFixed(1)}s counted / ${(active / 1000).toFixed(1)}s active / clip ${(end / 1000).toFixed(0)}s`)
    for (const e of eps.slice(0, 3)) console.log(`   at ${(e.t / 1000).toFixed(1)}s name=${e.name ?? '-'} incline=${e.inc?.toFixed(0)} ${JSON.stringify(e.ev)}`)
  }
}
console.log('\nclips', totals.clips, '| with a mismatch', totals.clipsWithMismatch,
  '| counted mismatch', (totals.mismatchMs / 1000).toFixed(1), 's vs active', (totals.activeMs / 1000).toFixed(1), 's')
console.log('names', JSON.stringify(totals.names))
console.log('push-up named while upright (frames)', totals.pushupNamedUpright)
console.log(`deep-squat frames (knee < 100°) the classifier calls push-up: ${totals.deepPushup}/${totals.deep} (${(100 * totals.deepPushup / Math.max(1, totals.deep)).toFixed(1)}%)`)
console.log('form errors that fired inside a rep', totals.errIn, '| between reps / standing', totals.errOut)
