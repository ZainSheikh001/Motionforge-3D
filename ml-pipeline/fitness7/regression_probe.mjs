// Engine regression probe (15 Oct): the SAME checks on any copy of the app (APP=<repo root>),
// so the known-good engine and HEAD are compared like for like. Exercise selected = exercise
// performed unless stated. Uses only modules that exist in every engine version.
//
//   node --import ./esm-loader.mjs regression_probe.mjs [--json out.json] [--only ex,ex]
//   APP=D:/mf-good node --import ./esm-loader.mjs regression_probe.mjs --json good.json
//
// Synthetic (scripts/lib/exerciseSim.mjs, every supported view):
//   full_partial   stand · 6 full reps · 3 partial reps (mover misses the end band) · stand
//                  → valid / partial_range / other rejections / attempts dropped, form errors on
//                  the full reps, mismatch seconds, error shown at the start pose after a rep
//   plank_hold     push-up: get down · 4 reps · hold the plank 8 s · 3 reps → never "row"
//   curl_squats    curl selected: 3 curls, then 6 squats → mismatch detected
// Real footage (dataset good + bad clips, user clips):
//   gt reps · valid · partial_range · GT-partial reps counted valid (rep window's best mover
//   value misses the end band) · good valid reps with a form error · false-mismatch seconds ·
//   error shown at the start pose after a rep (carried over from the rep), ms per minute
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const ROOT = process.env.APP ? pathToFileURL(process.env.APP.replace(/[\\/]?$/, '/')).href : new URL('../../', import.meta.url).href
const imp = (p) => import(new URL(p, ROOT).href)
const { calculateAllAngles } = await imp('motionforge-frontend/src/utils/angleCalculator3D.js')
const { createMovementSession } = await imp('motionforge-frontend/src/utils/movementSession.js')
const { classifyExercise, _setModelForTesting } = await imp('motionforge-frontend/src/utils/exerciseClassifier.js')
const { MOVEMENT_SPECS } = await imp('motionforge-frontend/src/utils/movementSpecs.js')
// the simulator from THIS checkout (identical input for every engine)
const { simulate } = await import('../../motionforge-frontend/scripts/lib/exerciseSim.mjs')
_setModelForTesting(JSON.parse(readFileSync(new URL('motionforge-frontend/src/utils/exerciseClassifierModel.json', ROOT), 'utf8')))
const classify = (a) => (a ? classifyExercise(a) : null)
const { MOVEMENT } = await imp('motionforge-frontend/src/utils/constants.js')
for (const [k, v] of Object.entries(process.env)) if (k.startsWith('MOVEMENT_') && k.slice(9) in MOVEMENT) MOVEMENT[k.slice(9)] = +v

const args = process.argv.slice(2)
const OUT = args.includes('--json') ? args[args.indexOf('--json') + 1] : null
const ONLY = args.includes('--only') ? new Set(args[args.indexOf('--only') + 1].split(',')) : null
const EXS = ['squat', 'dumbbell_bicep_curl', 'pushup', 'dumbbell_bent_over_row', 'dumbbell_side_bend'].filter((e) => !ONLY || ONLY.has(e))
const DS = { squat: 'squat', dumbbell_bicep_curl: 'bicep_curl', pushup: 'push_up', dumbbell_bent_over_row: 'back', dumbbell_side_bend: 'abs' }
const VIEWS = { dumbbell_side_bend: [0] }
const YAW_NAME = { 0: 'front', 45: 'diagonal', 90: 'side' }
// form-error keys (range / travel / mismatch aren't form errors)
const isForm = (k) => !/^(range|partial_range|travel_|exercise_mismatch|different_movement)/.test(k)
// partial depth per exercise (simulator phase): the mover clearly misses the end band but travels
// well past the wobble threshold — checked below against the spec (peak reported)
// three partial reps per exercise: about half way → just short of the end band (depth_sweep.mjs)
const PARTIAL_DEPTH = { squat: [0.45, 0.52, 0.58], dumbbell_bicep_curl: [0.45, 0.52, 0.58], pushup: [0.45, 0.52, 0.6],
  dumbbell_bent_over_row: [0.4, 0.47, 0.52], dumbbell_side_bend: [0.45, 0.52, 0.6] }
const INTO = { pushup: [{ movement: 'get_down', reps: 1, repMs: 2000 }], dumbbell_bent_over_row: [{ movement: 'hinge_down', reps: 1, repMs: 1500 }] }

/** Feeds frames through the app's session; tracks error carry-over at the start pose. */
function run(ex, frames) {
  const s = createMovementSession(ex, { classify })
  let atStartSince = null, inRepKeys = new Set(), lastRepKeys = new Set(), carryMs = 0, startCueMs = 0, names = new Set(), activeMs = 0, repsSeen = 0
  const carryKeys = {}
  let prevT = null
  for (const f of frames) {
    const o = f.angles ? s.onFrame(f.angles, f.visibility, f.t) : s.onNoPose(f.t)
    repsSeen += o.newReps?.length ?? 0
    const dt = prevT == null ? 0 : Math.min(100, f.t - prevT); prevT = f.t
    if (o.mismatch?.active) { activeMs += dt; if (o.mismatch.name) names.add(o.mismatch.name) }
    const units = Object.values(o.debug?.units ?? {}).filter((u) => u.stage !== 'missing')
    const inRep = units.some((u) => u.stage === 'moving' || u.stage === 'bottom')
    const atStart = units.length > 0 && units.every((u) => u.stage === 'ready')
    const shown = new Set([...(o.errors ?? []).map((e) => e.key), ...(o.cue ? [o.cue.key] : [])])
    if (inRep) { for (const k of shown) inRepKeys.add(k); atStartSince = null }
    if (atStart) {
      if (atStartSince == null) { atStartSince = f.t; lastRepKeys = inRepKeys; inRepKeys = new Set() }
      // ≥ 300 ms after returning to the start pose, an error from the rep is still shown
      if (f.t - atStartSince >= 300 && repsSeen > 0) {
        const carried = [...shown].filter((k) => lastRepKeys.has(k))
        if (carried.length) carryMs += dt
        for (const k of carried) carryKeys[k.replace(/_(left|right)$/, '')] = (carryKeys[k.replace(/_(left|right)$/, '')] ?? 0) + dt
        if (shown.size) startCueMs += dt
      }
    } else if (!inRep) atStartSince = null
  }
  const end = frames.at(-1).t
  const sum = s.summary(end)
  return { reps: sum.reps, mismatchS: s.mismatchMs(end) / 1000, carryMs, carryKeys, startCueMs, names: [...names], activeS: activeMs / 1000 }
}

const sim = (segs, yaw, seed = 5) => simulate(segs, { yaw, noise: 0.004, seed })

// ── synthetic ────────────────────────────────────────────────────────────────────────────
const synth = {}
for (const ex of EXS) {
  for (const yaw of VIEWS[ex] ?? [0, 45, 90]) {
    const key = `${ex}|${YAW_NAME[yaw]}`
    const arms = ex === 'dumbbell_bicep_curl' || ex === 'dumbbell_bent_over_row' ? ['both', 'alternate'] : [null]
    for (const a of arms) {
      const k = a ? `${key}|${a}` : key
      const segs = [{ movement: 'stand', reps: 1, repMs: 1500 }, ...(INTO[ex] ?? []),
        { exercise: ex, reps: 9, restMs: 600, depthRep: [1, 1, 1, 1, 1, 1, ...PARTIAL_DEPTH[ex]], ...(a ? { arms: a } : {}) }]
      // per-rep rest so each rep returns to the start pose (restMs only follows the segment)
      const frames = []
      let t = 0
      for (const seg of segs) {
        const reps = seg.exercise ? seg.reps : 1
        for (let r = 0; r < reps; r++) {
          const one = seg.exercise ? { ...seg, reps: 1, depth: seg.depthRep[r], depthRep: undefined, restMs: 900 } : seg
          // alternate arms: the simulator picks the arm by rep index — keep alternating
          const fr = simulate([one], { yaw, noise: 0.004, seed: 5 + frames.length, ...(a === 'alternate' ? {} : {}) })
          if (a === 'alternate' && seg.exercise && r % 2) {
            const alt = simulate([{ ...one, arms: 'right' }], { yaw, noise: 0.004, seed: 5 + frames.length })
            fr.splice(0, fr.length, ...alt)
          } else if (a === 'alternate' && seg.exercise) {
            const alt = simulate([{ ...one, arms: 'left' }], { yaw, noise: 0.004, seed: 5 + frames.length })
            fr.splice(0, fr.length, ...alt)
          }
          for (const f of fr) frames.push({ ...f, t: t + f.t, partial: seg.exercise && r >= 6 })
          t += fr.at(-1).t + 33.3
        }
      }
      for (const f of sim([{ movement: 'stand', reps: 1, repMs: 2500 }], yaw)) frames.push({ ...f, t: t + f.t })
      const r = run(ex, frames)
      const partialStart = frames.find((f) => f.partial)?.t ?? Infinity
      const full = r.reps.filter((x) => x.end_t < partialStart)
      const part = r.reps.filter((x) => x.end_t >= partialStart)
      synth[k] = {
        test: 'full_partial', valid: r.reps.filter((x) => x.valid).length,
        fullValid: full.filter((x) => x.valid).length, partialValid: part.filter((x) => x.valid).length,
        partialRejected: part.filter((x) => x.rejected_reason === 'partial_range').length,
        partialLogged: part.length, otherRejected: r.reps.filter((x) => !x.valid && x.rejected_reason !== 'partial_range').map((x) => x.rejected_reason),
        diffMovement: r.reps.filter((x) => x.rejected_reason === 'different_movement').length,
        fullFlagged: full.filter((x) => (x.errors_detected ?? []).some(isForm)).length,
        flags: [...new Set(full.flatMap((x) => (x.errors_detected ?? []).filter(isForm)))],
        partialPeaks: part.map((x) => x.key_metric), mismatchS: +r.mismatchS.toFixed(1), names: r.names,
        carryMs: Math.round(r.carryMs), carryKeys: r.carryKeys, startCueMs: Math.round(r.startCueMs),
      }
    }
  }
}
// push-up held in plank
if (EXS.includes('pushup')) {
  for (const yaw of [0, 45, 90]) {
    const frames = sim([{ movement: 'stand', reps: 1, repMs: 1500 }, ...INTO.pushup, { exercise: 'pushup', reps: 4, restMs: 500 },
      { exercise: 'pushup', reps: 1, repMs: 8000, depth: 0 }, { exercise: 'pushup', reps: 3, restMs: 1500 }], yaw)
    const r = run('pushup', frames)
    synth[`pushup|${YAW_NAME[yaw]}|plank_hold`] = { test: 'plank_hold', valid: r.reps.filter((x) => x.valid).length, mismatchS: +r.mismatchS.toFixed(1), names: r.names,
      rowNamed: r.names.includes('dumbbell_bent_over_row') }
  }
}
// curl selected, doing squats
if (EXS.includes('dumbbell_bicep_curl')) {
  for (const yaw of [0, 45, 90]) {
    const frames = sim([{ movement: 'stand', reps: 1, repMs: 1500 }, { exercise: 'dumbbell_bicep_curl', reps: 3, restMs: 500 },
      { exercise: 'squat', reps: 6, restMs: 300 }], yaw)
    const r = run('dumbbell_bicep_curl', frames)
    synth[`dumbbell_bicep_curl|${YAW_NAME[yaw]}|curl_squats`] = { test: 'curl_squats', detected: r.activeS > 0, mismatchS: +r.mismatchS.toFixed(1), names: r.names,
      validDuringSquats: r.reps.filter((x) => x.valid).length - 3 }
  }
}

// ── real footage ─────────────────────────────────────────────────────────────────────────
const BIN = new URL('./bin/', import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json', BIN), 'utf8'))
const pts = (buf, f, o) => Array.from({ length: 33 }, (_, j) => { const b = (f * 33 + j) * 8 + o; return { x: buf[b], y: buf[b + 1], z: buf[b + 2], visibility: buf[b + 3] } })
function clipFrames(v) {
  const raw = readFileSync(new URL(`${v.id}.bin`, BIN))
  const buf = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  const out = []
  for (let f = 0; f < v.frames; f++) {
    const t = (f * 1000) / v.fps
    if (Number.isNaN(buf[f * 264])) { out.push({ angles: null, t }); continue }
    const img = pts(buf, f, 0)
    out.push({ angles: calculateAllAngles(img, pts(buf, f, 4)), visibility: img.map((p) => p.visibility), t })
  }
  return out
}
const gt = {}
for (const ds of new Set(Object.values(DS))) {
  let text
  try { text = readFileSync(new URL(`reps_${ds}.csv`, import.meta.url), 'utf8') } catch { continue }
  for (const line of text.split(/\r?\n/).slice(1)) {
    if (!line) continue
    const [id, , start, , end] = line.split(',')
    ;(gt[id] ??= []).push({ start: +start, end: +end })
  }
}
const sides = (field) => (field.includes('{s}') ? ['left', 'right'].map((s) => field.replace('{s}', s)) : [field])
/** Does the GT rep's best mover value (any arm) reach the spec's end band? */
function gtFull(ex, frames, g) {
  const m = MOVEMENT_SPECS[ex].mover
  const dec = m.direction === 'decrease'
  let best = null
  for (let i = g.start; i <= g.end && i < frames.length; i++) {
    const a = frames[i].angles; if (!a) continue
    for (const f of sides(m.field)) { const x = a[f]; if (typeof x !== 'number' || Number.isNaN(x)) continue; best = best == null ? x : dec ? Math.min(best, x) : Math.max(best, x) }
  }
  if (best == null) return null
  // a clear miss: more than 3° short of the end band
  return dec ? best <= m.end + 3 : best >= m.end - 3
}
const real = {}
for (const v of index) {
  const ex = Object.keys(DS).find((k) => DS[k] === v.exercise || (v.subject.startsWith('U') && v.id.includes(DS[k])))
  if (!ex || !EXS.includes(ex)) continue
  const view = v.subject.startsWith('U') ? 'user' : v.view
  if (VIEWS[ex] && view !== 'front' && view !== 'user') continue
  const frames = clipFrames(v)
  const r = run(ex, frames)
  const key = `${ex}|${view}|${v.quality}`
  const acc = (real[key] ??= { clips: 0, gtReps: 0, gtPartial: 0, gtPartialValid: 0, attempts: 0, valid: 0, partial: 0, flaggedValid: 0, mismatchS: 0, minutes: 0, carryMs: 0, flagKeys: {} })
  acc.clips++
  acc.attempts += r.reps.length
  acc.valid += r.reps.filter((x) => x.valid).length
  acc.partial += r.reps.filter((x) => x.rejected_reason === 'partial_range').length
  for (const x of r.reps.filter((y) => y.valid)) {
    const ks = (x.errors_detected ?? []).filter(isForm)
    if (ks.length) acc.flaggedValid++
    for (const k of ks) acc.flagKeys[k] = (acc.flagKeys[k] ?? 0) + 1
  }
  acc.mismatchS += r.mismatchS
  acc.minutes += frames.at(-1).t / 60000
  acc.carryMs += r.carryMs
  acc.carryKeys ??= {}
  for (const [k, ms] of Object.entries(r.carryKeys)) acc.carryKeys[k] = (acc.carryKeys[k] ?? 0) + ms
  for (const g of gt[v.id] ?? []) {
    acc.gtReps++
    const full = gtFull(ex, frames, g)
    if (full !== false) continue
    acc.gtPartial++
    const t0 = (g.start * 1000) / v.fps, t1 = (g.end * 1000) / v.fps + 1000
    if (r.reps.some((x) => x.valid && x.end_t >= t0 && x.end_t <= t1)) acc.gtPartialValid++
  }
}
for (const a of Object.values(real)) { a.mismatchS = +a.mismatchS.toFixed(1); a.carryPerMin = Math.round(a.carryMs / Math.max(a.minutes, 1e-6)); a.minutes = +a.minutes.toFixed(1); delete a.carryMs
  a.carryKeys = Object.fromEntries(Object.entries(a.carryKeys ?? {}).sort((x, y) => y[1] - x[1]).slice(0, 4).map(([k, ms]) => [k, Math.round(ms / Math.max(a.minutes, 1e-6))])) }

const result = { app: process.env.APP ?? 'HEAD', synth, real }
if (OUT) writeFileSync(OUT, JSON.stringify(result, null, 1))
for (const [k, v] of Object.entries(synth)) console.log(k.padEnd(48), JSON.stringify(v))
for (const [k, v] of Object.entries(real)) console.log(k.padEnd(48), JSON.stringify(v))
