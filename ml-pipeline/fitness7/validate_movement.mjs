// Real-footage validation of the NEW pipeline: movementValidator + movementMismatch (the
// app's own modules) on every dataset / Kaggle / user clip. Frames are fed at the clip's own
// timestamps (validator timing is time-based, not frame-count based).
//
//   node --import ./esm-loader.mjs validate_movement.mjs            → movement_validation.json
//   SELECT=<appKey> …  pretend the user picked that exercise (wrong-exercise detection)

import { readFileSync, writeFileSync } from 'node:fs'
import { calculateAllAngles } from '../../motionforge-frontend/src/utils/angleCalculator3D.js'
import { createMovementValidator } from '../../motionforge-frontend/src/utils/movementValidator.js'
import { createMismatchDetector } from '../../motionforge-frontend/src/utils/movementMismatch.js'
import { appClassifier } from './app_classifier.mjs'


const APP_KEY = { push_up: 'pushup', abs: 'dumbbell_side_bend', back: 'dumbbell_bent_over_row',
  squat: 'squat', bicep_curl: 'dumbbell_bicep_curl', deadlift: 'deadlift', hip_thrust: 'hip_thrust',
  shoulder: 'dumbbell_shoulder_press' }   // shoulder press added 2026-12-05 (front / 45° only)
const SELECT = process.env.SELECT || null
const OUT = process.env.OUT || 'movement_validation.json'
const only = process.argv[2] ? new Set(process.argv[2].split(',')) : null

const BIN = new URL('./bin/', import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json', BIN), 'utf8'))
const pts = (buf, f, o) => Array.from({ length: 33 }, (_, j) => {
  const b = (f * 33 + j) * 8 + o
  return { x: buf[b], y: buf[b + 1], z: buf[b + 2], visibility: buf[b + 3] }
})

function run(v) {
  const ex = SELECT || APP_KEY[v.exercise]
  const raw = readFileSync(new URL(`${v.id}.bin`, BIN))
  const buf = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  const val = createMovementValidator(ex)
  const mm = createMismatchDetector(ex)
  const classify = appClassifier(ex, v.subject)   // as in the live app (CLASSIFIER=old / 0: see app_classifier.mjs)
  const events = []
  let mismatchMs = 0, firstMismatchT = null, lastT = 0, statuses = {}
  const names = {}
  for (let f = 0; f < v.frames; f++) {
    const t = (f * 1000) / (v.fps || 15)
    const found = !Number.isNaN(buf[f * 264])
    let o, m
    if (found) {
      const img = pts(buf, f, 0)
      const a = calculateAllAngles(img, pts(buf, f, 4))
      o = val.onFrame(a, img.map((p) => p.visibility), t)
      m = mm.onFrame(a, img.map((p) => p.visibility), t, o, classify ? classify(a) : null)
    } else {
      o = val.onNoPose(t)
      m = mm.onFrame(null, null, t, o, null)
    }
    statuses[o.status] = (statuses[o.status] ?? 0) + 1
    for (const e of o.repEvents) events.push({ ...e, mismatch: m.active || m.recoveredNow })
    // as in movementSession: when a mismatch starts, reps that ended since its evidence began are revoked
    if (m.activatedNow) for (const e of events) if (e.endT >= m.evidenceStartT) e.mismatch = true
    if (m.active) { mismatchMs += t - lastT; firstMismatchT ??= t; names[m.name ?? 'generic'] = (names[m.name ?? 'generic'] ?? 0) + 1 }
    lastT = t
  }
  events.push(...val.flush(lastT))
  const counted = events.filter((e) => e.valid && !e.mismatch)
  const rejected = events.filter((e) => !(e.valid && !e.mismatch))
  const reasons = {}
  for (const e of rejected) { const r = e.mismatch && e.valid ? 'different_movement' : e.reason; reasons[r] = (reasons[r] ?? 0) + 1 }
  return {
    id: v.id, exercise: v.exercise, quality: v.quality, view: v.view, subject: v.subject, selected: ex,
    counted: counted.length, rejected: rejected.length, attempts: events.length, reasons,
    mismatchFraction: lastT ? mismatchMs / lastT : 0, firstMismatchT, mismatchNames: names, statuses,
    triggers: mm.telemetry(lastT).episodes.map((e) => e.trigger),
  }
}

const results = index.filter((v) => APP_KEY[v.exercise] && (!only || only.has(v.exercise)) && APP_KEY[v.exercise] !== SELECT).map(run)
writeFileSync(new URL(`./${OUT}`, import.meta.url), JSON.stringify(results))
console.log(`validated ${results.length} videos -> ${OUT}`)
