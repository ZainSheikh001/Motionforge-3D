// QA Part D — headless copy of the live page's per-frame loop (LiveWorkoutPage.jsx), calling
// the SAME app modules, imported read-only:
//   landmarkStabilizer.process(image, world, t, fps) → calculateAllAngles(image, world) →
//   createMovementSession(ex, { classify: classifyExercise }).onFrame(angles, vis, t)
//   (onNoPose when no body) → createSetTracker(free target) for the set count.
// Nothing in the app is modified; this file only feeds frames and records what comes out.
import { readFileSync } from 'node:fs'
import { createLandmarkStabilizer } from '../../src/utils/landmarkStabilizer.js'
import { calculateAllAngles } from '../../src/utils/angleCalculator3D.js'
import { createMovementSession } from '../../src/utils/movementSession.js'
import { createSetTracker } from '../../src/utils/setTracker.js'
import { _setModelForTesting, classifyExercise } from '../../src/utils/exerciseClassifier.js'
import { MOVEMENT_SPECS } from '../../src/utils/movementSpecs.js'

// the app's classifier, as in the live page (fetch can't load the bundled JSON in Node)
_setModelForTesting(JSON.parse(readFileSync(new URL('../../src/utils/exerciseClassifierModel.json', import.meta.url), 'utf8')))

const RANGE_KEYS = ['range', 'partial_range', 'travel_', 'exercise_mismatch']
export const isFormKey = (k) => !!k && !RANGE_KEYS.some((p) => k.startsWith(p))

/**
 * frames: [{ t (ms), image: [33 × {x,y,z,visibility}] | null, world: [...] | null }]
 * → { reps, cues (rising edges of the shown cue), mismatchMs, firstMismatchT, outOfFrame, frames }
 */
export function runEngine(exercise, frames, fps = 15) {
  const stab = createLandmarkStabilizer()
  const session = createMovementSession(exercise, { classify: classifyExercise })
  const tracker = createSetTracker(null)
  const reps = []
  const cues = []
  let prevCue = null, mismatchMs = 0, firstMismatchT = null, lastT = null, missing = 0, statusMissing = 0
  const views = {}
  for (const f of frames) {
    const t = f.t
    if (lastT != null && session.mismatchMs) { /* mismatch time read at the end */ }
    if (!f.image) {
      session.onNoPose(t); missing++; prevCue = null; lastT = t
      continue
    }
    const st = stab.process(f.image, f.world ?? null, t, fps)
    if (!st.image) { session.onNoPose(t); missing++; prevCue = null; lastT = t; continue }
    const angles = calculateAllAngles(st.image, st.world ?? null)
    const fr = session.onFrame(angles, st.image.map((l) => l?.visibility ?? 0), t)
    if (fr.status === 'missing') statusMissing++
    if (fr.view) views[fr.view] = (views[fr.view] ?? 0) + 1
    for (const r of fr.newReps ?? []) reps.push({ ...r, endT: t })
    if (fr.revokedReps?.length) for (const rv of fr.revokedReps) {
      const hit = reps.find((x) => x.rep_number === rv.rep_number && x.valid)
      if (hit) { hit.valid = false; hit.revoked = true }
    }
    tracker.update(fr.repCount ?? 0, t)
    const cueKey = fr.cue?.key ?? null
    if (cueKey && cueKey !== prevCue) cues.push({ t, key: cueKey, text: fr.cue?.message ?? fr.cue?.text ?? null, form: isFormKey(cueKey) })
    prevCue = cueKey
    if (fr.mismatch?.active && firstMismatchT == null) firstMismatchT = t
    lastT = t
  }
  const end = lastT ?? 0
  const summary = session.summary(end)
  mismatchMs = session.mismatchMs(end)
  return { reps: summary?.reps ?? reps, liveReps: reps, cues, mismatchMs, firstMismatchT, missingFrames: missing,
    statusMissingFrames: statusMissing, frames: frames.length, durationMs: end, views, summary }
}

/** Per-clip metrics from an engine run (reps = summary reps: { valid, rejected_reason, errors: [{key}] }). */
export function clipMetrics(run) {
  const reps = run.reps ?? []
  const attempts = reps.length
  const valid = reps.filter((r) => r.valid).length
  const withForm = reps.filter((r) => (r.errors_detected ?? r.errors ?? []).some((e) => isFormKey(e.key ?? e))).length
  const formCues = run.cues.filter((c) => c.form).length
  return { attempts, valid, rejected: attempts - valid, reps_with_form_error: withForm, form_cues: formCues,
    minutes: run.durationMs / 60000, mismatch_s: run.mismatchMs / 1000, first_mismatch_s: run.firstMismatchT != null ? run.firstMismatchT / 1000 : null,
    tracking_loss_pct: run.frames ? (100 * run.missingFrames) / run.frames : 0 }
}

export const SPEC_VIEWS = Object.fromEntries(Object.entries(MOVEMENT_SPECS).map(([k, s]) => [k, s.views ?? null]))

/** Read one landmark binary of the fitness7 pipeline (bin/<id>.bin: frames × 33 × (image xyzv, world xyzv)). */
export function readBin(binDir, id, nFrames, fps) {
  const raw = readFileSync(new URL(`${id}.bin`, binDir))
  const buf = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)
  const pts = (f, o) => Array.from({ length: 33 }, (_, j) => {
    const b = (f * 33 + j) * 8 + o
    return { x: buf[b], y: buf[b + 1], z: buf[b + 2], visibility: buf[b + 3] }
  })
  const frames = []
  for (let f = 0; f < nFrames; f++) {
    const t = (f * 1000) / (fps || 15)
    const found = !Number.isNaN(buf[f * 264])
    frames.push(found ? { t, image: pts(f, 0), world: pts(f, 4) } : { t, image: null, world: null })
  }
  return frames
}
