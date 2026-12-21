// Real-session probe for false wrong-exercise time and fake rep attempts — every selectable
// exercise. Each genuine good-form clip (dataset, every supported view, plus the user's own clips
// from user_clips.py where they exist) is wrapped in what a real session has around the sets:
//   start: stand still · fidget (hand to face / phone) · walk into place · stand · get into
//          position (down into a plank for push-ups, hinge over for rows)
//   end:   get out of position · stand still · reach toward the screen (End)
// Setup / end frames come from the parametric simulator (same camera yaw as the clip); the
// exercise frames are the real landmarks. Run through the app's own session + classifier.
//
//   node --import ./esm-loader.mjs session_mismatch_probe.mjs [--json out.json]
import { readFileSync, writeFileSync } from 'node:fs'
import { calculateAllAngles } from '../../motionforge-frontend/src/utils/angleCalculator3D.js'
import { createMovementSession } from '../../motionforge-frontend/src/utils/movementSession.js'
import { classifyExercise, _setModelForTesting } from '../../motionforge-frontend/src/utils/exerciseClassifier.js'
import { MOVEMENT_SPECS } from '../../motionforge-frontend/src/utils/movementSpecs.js'
import { simulate } from '../../motionforge-frontend/scripts/lib/exerciseSim.mjs'

_setModelForTesting(JSON.parse(readFileSync(new URL('../../motionforge-frontend/src/utils/exerciseClassifierModel.json', import.meta.url), 'utf8')))
const BIN = new URL('./bin/', import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json', BIN), 'utf8'))
const APP = { squat: 'squat', bicep_curl: 'dumbbell_bicep_curl', push_up: 'pushup', back: 'dumbbell_bent_over_row', abs: 'dumbbell_side_bend', shoulder: 'dumbbell_shoulder_press' }
const YAW = { front: 0, side: 90, diagonal: 45, user: 0 }
const pts = (buf, f, o) => Array.from({ length: 33 }, (_, j) => { const b = (f * 33 + j) * 8 + o; return { x: buf[b], y: buf[b + 1], z: buf[b + 2], visibility: buf[b + 3] } })

function clipFrames(v) {
  const raw = readFileSync(new URL(`${v.id}.bin`, BIN))
  const buf = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  const out = []
  for (let f = 0; f < v.frames; f++) {
    if (Number.isNaN(buf[f * 264])) { out.push({ angles: null }); continue }
    const img = pts(buf, f, 0)
    out.push({ angles: calculateAllAngles(img, pts(buf, f, 4)), visibility: img.map((p) => p.visibility) })
  }
  return out
}

const START = [{ movement: 'stand', reps: 1, repMs: 3000 }, { movement: 'fidget', reps: 2, repMs: 1500 },
  { movement: 'walk', reps: 3, repMs: 1000 }, { movement: 'stand', reps: 1, repMs: 2000 }]
const END = [{ movement: 'stand', reps: 1, repMs: 3000 }, { movement: 'reach', reps: 1, repMs: 1800 }, { movement: 'stand', reps: 1, repMs: 800 }]
const INTO = { pushup: [{ movement: 'get_down', reps: 1, repMs: 2000 }], dumbbell_bent_over_row: [{ movement: 'hinge_down', reps: 1, repMs: 1500 }] }
const OUT = { pushup: [{ movement: 'stand_up_plank', reps: 1, repMs: 2000 }], dumbbell_bent_over_row: [{ movement: 'hinge_up', reps: 1, repMs: 1500 }] }

export function runSession(v, app) {
  const fps = v.fps
  const sim = (segs) => simulate(segs, { fps, yaw: YAW[v.view] ?? 0, noise: 0.004, seed: 7 })
  const pre = sim([...START, ...(INTO[app] ?? [])])
  const clip = clipFrames(v)
  const post = sim([...(OUT[app] ?? []), ...END])
  const dt = 1000 / fps
  // 1 s blend at each join (a person moves into / out of position — the synthetic pose and the
  // real one don't teleport into each other in one frame)
  const blend = (a, b, n) => Array.from({ length: n }, (_, i) => {
    const w = (i + 1) / (n + 1), angles = {}
    for (const k of Object.keys(b.angles)) {
      const x = a.angles[k], y = b.angles[k]
      angles[k] = typeof x === 'number' && typeof y === 'number' && !Number.isNaN(x) && !Number.isNaN(y) ? x + (y - x) * w : y
    }
    return { angles, visibility: b.visibility }
  })
  const firstReal = clip.find((f) => f.angles), lastReal = clip.findLast((f) => f.angles)
  const inJoin = firstReal ? blend(pre.at(-1), firstReal, Math.round(fps)) : []
  const outJoin = lastReal ? blend(lastReal, post[0], Math.round(fps)) : []
  const lead = [...pre, ...inJoin]
  const frames = [...lead, ...clip, ...outJoin, ...post].map((f, i) => ({ ...f, t: i * dt }))
  const clipStart = lead.length * dt, clipEnd = (lead.length + clip.length) * dt
  const s = createMovementSession(app, { classify: classifyExercise })
  const trace = []
  let wasActive = false
  for (const f of frames) {
    const o = f.angles ? s.onFrame(f.angles, f.visibility, f.t) : s.onNoPose(f.t)
    if (process.env.TRACE === v.id && o.mismatch && (o.mismatch.active !== wasActive || o.newReps?.length)) {
      trace.push(`${(f.t / 1000).toFixed(1)}s active=${o.mismatch.active} reps+${o.newReps?.map((r) => r.valid ? 'V' : r.rejected_reason).join(',') ?? ''} ` +
        `inc=${f.angles?.trunkInclineDeg?.toFixed(0)} ${JSON.stringify(o.mismatch.evidence)}`)
    }
    wasActive = !!o.mismatch?.active
  }
  if (trace.length) console.log(trace.join(String.fromCharCode(10)))
  const end = frames.at(-1).t
  const sum = s.summary(end)
  const reps = sum.reps
  const outside = reps.filter((r) => (r.end_t ?? 0) < clipStart || (r.end_t ?? 0) > clipEnd + 1500)   // (+ the 1 s blend-out: the last real rep may finish in it)
  // a genuine 3-minute session has ONE setup and ONE exit; only the exercise part scales
  const phaseS = (ph) => sum.mismatchEpisodes.filter((e) => (e.start < clipStart ? 'setup' : e.start > clipEnd ? 'end' : 'exercise') === ph)
    .reduce((a, e) => a + e.duration_ms / 1000, 0)
  const exerciseS = (clipEnd - clipStart) / 1000, aroundS = end / 1000 - exerciseS
  const per3 = phaseS('setup') + phaseS('end') + phaseS('exercise') * Math.max(0, 180 - aroundS) / Math.max(1, exerciseS)
  return {
    id: v.id, view: v.view, seconds: end / 1000, per3min: per3,
    mismatchS: s.mismatchMs(end) / 1000,
    episodes: sum.mismatchEpisodes.map((e) => ({ at: +(e.start / 1000).toFixed(1), as: e.detected_as, s: +(e.duration_ms / 1000).toFixed(1),
      phase: e.start < clipStart ? 'setup' : e.start > clipEnd ? 'end' : 'exercise' })),
    attempts: reps.length, valid: reps.filter((r) => r.valid).length,
    outsideAttempts: outside.length,
    outsideWhere: outside.map((r) => `${r.valid ? 'V' : r.rejected_reason}@${(((r.end_t ?? 0) - ((r.end_t ?? 0) < clipStart ? clipStart : clipEnd)) / 1000).toFixed(1)}s${(r.end_t ?? 0) < clipStart ? '<start' : '>end'}`), differentMovement: reps.filter((r) => r.rejected_reason === 'different_movement').length,
  }
}

const results = {}
for (const v of index) {
  const app = APP[v.exercise]
  if (!app || (v.quality !== 'good' && v.view !== 'user')) continue
  const views = MOVEMENT_SPECS[app].views
  if (v.view !== 'user' && views && !views.includes(v.view)) continue
  ;(results[app] ??= []).push(runSession(v, app))
}

const pct = (a, b) => (b ? (100 * a / b).toFixed(0) : '0')
console.log('exercise                videos  mismatch s/video (mean · max)  3-min session (mean · worst)  naive×scale  videos>0  setup/end attempts  diff-movement')
for (const [app, rs] of Object.entries(results)) {
  const ms = rs.map((r) => r.mismatchS)
  const naive = rs.reduce((a, r) => a + r.mismatchS / r.seconds * 180, 0) / rs.length
  const per3 = rs.reduce((a, r) => a + r.per3min, 0) / rs.length
  const worst3 = Math.max(...rs.map((r) => r.per3min))
  console.log(`${app.padEnd(24)}${String(rs.length).padStart(5)}   ${(ms.reduce((a, b) => a + b, 0) / rs.length).toFixed(2).padStart(6)} · ${Math.max(...ms).toFixed(1).padStart(5)}` +
    `${per3.toFixed(2).padStart(14)} · ${worst3.toFixed(1).padStart(5)}${naive.toFixed(2).padStart(13)}${(`${rs.filter((r) => r.mismatchS > 0).length} (${pct(rs.filter((r) => r.mismatchS > 0).length, rs.length)}%)`).padStart(12)}` +
    `${String(rs.reduce((a, r) => a + r.outsideAttempts, 0)).padStart(14)}${String(rs.reduce((a, r) => a + r.differentMovement, 0)).padStart(16)}`)
}
const users = Object.values(results).flat().filter((r) => r.view === 'user')
if (users.length) console.log('\nuser clips:', users.map((r) => `${r.id} ${r.mismatchS.toFixed(1)}s`).join(' · '))
const worst = Object.values(results).flat().filter((r) => r.mismatchS > 0).sort((a, b) => b.mismatchS - a.mismatchS).slice(0, 8)
for (const r of worst) console.log(`  ${r.id.padEnd(36)} ${r.mismatchS.toFixed(1)} s  ${JSON.stringify(r.episodes)}`)
const out = process.argv.indexOf('--json')
if (out > 0) writeFileSync(process.argv[out + 1], JSON.stringify(results, null, 1))
