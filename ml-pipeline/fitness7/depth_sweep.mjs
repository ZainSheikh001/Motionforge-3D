// Rep depth sweep: one exercise, reps of increasing depth (simulator phase 0–1), each followed by
// a return to the start pose. Per depth: the mover's peak, the engine's verdict (valid /
// rejected reason / dropped = not logged at all) and whether a cue is still shown at the start.
//   [APP=<repo>] node --import ./esm-loader.mjs depth_sweep.mjs [ex] [yaw] [arms]
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const ROOT = process.env.APP ? pathToFileURL(process.env.APP.replace(/[\\/]?$/, '/')).href : new URL('../../', import.meta.url).href
const imp = (p) => import(new URL(p, ROOT).href)
const { createMovementSession } = await imp('motionforge-frontend/src/utils/movementSession.js')
const { classifyExercise, _setModelForTesting } = await imp('motionforge-frontend/src/utils/exerciseClassifier.js')
const { MOVEMENT_SPECS } = await imp('motionforge-frontend/src/utils/movementSpecs.js')
const { simulate } = await import('../../motionforge-frontend/scripts/lib/exerciseSim.mjs')
_setModelForTesting(JSON.parse(readFileSync(new URL('motionforge-frontend/src/utils/exerciseClassifierModel.json', ROOT), 'utf8')))

const [ex = 'dumbbell_bicep_curl', yawS = '90', armsArg] = process.argv.slice(2)
const yaw = +yawS
const INTO = { pushup: [{ movement: 'get_down', reps: 1, repMs: 2000 }], dumbbell_bent_over_row: [{ movement: 'hinge_down', reps: 1, repMs: 1500 }] }
const depths = [0.3, 0.4, 0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8, 0.9, 1]
const m = MOVEMENT_SPECS[ex].mover
console.log(`${ex} yaw ${yaw} mover ${m.field} start ${m.start} end ${m.end} minRom ${m.minRom}`)
for (const d of depths) {
  // 3 full reps first (personal range), then 2 reps at this depth
  const segs = [{ movement: 'stand', reps: 1, repMs: 1500 }, ...(INTO[ex] ?? []),
    { exercise: ex, reps: 3, restMs: 900, ...(armsArg ? { arms: armsArg } : {}) },
    { exercise: ex, reps: 2, depth: d, restMs: 1500, ...(armsArg ? { arms: armsArg } : {}) }]
  const frames = simulate(segs, { yaw, noise: 0.004, seed: 9 })
  const s = createMovementSession(ex, { classify: classifyExercise })
  const tProbe = frames.findIndex((f, i) => i > 0 && f.label === ex && frames.slice(0, i).filter((g) => g.label === ex).length >= 0) // unused
  let peak = null, cueAtStart = 0, prevT = 0, readySince = null
  const sepT = frames.filter((f) => f.label === ex).length ? null : null
  const fields = m.field.includes('{s}') ? ['left', 'right'].map((x) => m.field.replace('{s}', x)) : [m.field]
  // depth reps start after the 3rd rep's rest
  let nEx = 0, lastLabelEx = false, depthStartT = Infinity
  for (const f of frames) {
    // count rep starts by phase: a rep segment frame with ph returning to 0 after > 0
    const o = f.angles ? s.onFrame(f.angles, f.visibility, f.t) : s.onNoPose(f.t)
    if (f.label === ex && f.rep != null && f.ph === 0 && !lastLabelEx) { nEx++; }
    lastLabelEx = f.label === ex && f.ph > 0
    if (f.t >= depthStartT && f.angles) for (const k of fields) { const x = f.angles[k]; if (typeof x === 'number') peak = peak == null ? x : m.direction === 'decrease' ? Math.min(peak, x) : Math.max(peak, x) }
    const units = Object.values(o.debug?.units ?? {}).filter((u) => u.stage !== 'missing')
    const atStart = units.length && units.every((u) => u.stage === 'ready')
    readySince = atStart ? readySince ?? f.t : null
    if (f.t >= depthStartT && atStart && f.t - readySince >= 300 && ((o.errors ?? []).length || o.cue)) cueAtStart += f.t - prevT
    prevT = f.t
    if (depthStartT === Infinity && s.summary && o.newReps?.length) {
      // after the 3rd logged full rep, the depth reps follow
    }
    if (depthStartT === Infinity) {
      const cnt = (s._n = (s._n ?? 0) + (o.newReps?.length ?? 0))
      if (cnt >= 3) depthStartT = f.t
    }
  }
  const sum = s.summary(frames.at(-1).t)
  const tail = sum.reps.slice(3)
  const verdict = tail.map((r) => (r.valid ? 'VALID' : r.rejected_reason)).join(',') || 'dropped'
  console.log(`depth ${String(d).padEnd(5)} peak ${peak?.toFixed(1).padStart(6)}  →  ${verdict.padEnd(34)} logged ${tail.length}/2  cue@start ${Math.round(cueAtStart)}ms  errs ${[...new Set(tail.flatMap((r) => r.errors_detected))].join('|')}`)
}
