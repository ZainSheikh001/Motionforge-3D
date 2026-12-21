// End-to-end validation of the REAL app pipeline on the dataset videos.
// Mirrors LiveWorkoutPage.jsx's per-frame loop: calculateAllAngles → determinePhase →
// lenient + strict RepCounter → detectErrors (or phase cues) with the same 8-on / 4-off
// smoothing → cross-exercise strict counters + classifier mismatch logic.
//
// The dataset is 15 fps; each frame is fed twice so frame-count based debouncing
// (RepCounter window, error smoothing, classifier streaks) sees live-camera (30 fps) timing.
//
// Run: node --import ./esm-loader.mjs validate_app.mjs  → writes validation.json

import { readFileSync, writeFileSync } from 'node:fs'
import { calculateAllAngles } from '../../motionforge-frontend/src/utils/angleCalculator3D.js'
import { EXERCISE_DEFS, MISMATCH_PROBE_DEFS } from '../../motionforge-frontend/src/utils/exerciseDefinitions.js'
import { determinePhase, getErrorsFromPhase, RepCounter } from '../../motionforge-frontend/src/utils/poseEngine.js'
import { detectErrors } from '../../motionforge-frontend/src/utils/errorDetection3D.js'
import { RICH_ERROR_EXERCISES } from '../../motionforge-frontend/src/utils/exerciseCatalog.js'
import { classifyExercise, _setModelForTesting, CLASSIFIER_SUPPORTED_EXERCISES } from '../../motionforge-frontend/src/utils/exerciseClassifier.js'

const APP_KEY = { push_up: 'pushup', abs: 'dumbbell_side_bend', back: 'dumbbell_bent_over_row',
                  squat: 'squat', bicep_curl: 'dumbbell_bicep_curl', deadlift: 'deadlift', hip_thrust: 'hip_thrust' }
// LiveWorkoutPage.jsx constants
const SHOW_FRAMES = 8, CLEAR_FRAMES = 4
const MISMATCH_MIN_REPS = 2, MISMATCH_GRACE_FRAMES = 8 * 30
const CLASSIFIER_CONFIDENCE_MIN = 0.5, CLASSIFIER_DISAGREE_FRAMES = 25, CLASSIFIER_AGREE_FRAMES = 10

const readModel = (f) => JSON.parse(readFileSync(new URL(`../../motionforge-frontend/src/utils/${f}`, import.meta.url), 'utf8'))
_setModelForTesting(readModel('exerciseClassifierModel.json'))   // one unified model (train_classifier_unified.py)

const BIN = new URL('./bin/', import.meta.url)
const index = JSON.parse(readFileSync(new URL('index.json', BIN), 'utf8'))
const only = process.argv[2] ? new Set(process.argv[2].split(',')) : null
// BASELINE=1 → behave as the app did before the new exercises (other-exercise counters
// limited to the original definitions) to separate pre-existing from new mismatch alerts.
const NEW_KEYS = new Set(['pushup', 'dumbbell_side_bend', 'dumbbell_bent_over_row'])
const BASELINE = process.env.BASELINE === '1'
const OUT = process.env.OUT || 'validation.json'

const toPoints = (buf, frame, offset) => {
  const pts = new Array(33)
  for (let j = 0; j < 33; j++) {
    const b = (frame * 33 + j) * 8 + offset
    pts[j] = { x: buf[b], y: buf[b + 1], z: buf[b + 2], visibility: buf[b + 3] }
  }
  return pts
}

// SELECT=<appKey> → pretend the user picked that exercise (cross-exercise detection test).
// NO_EXT_CLASSIFIER=1 → skip the classifier for the new exercises (ablation).
const SELECT = process.env.SELECT || null
const NO_EXT_CLASSIFIER = process.env.NO_EXT_CLASSIFIER === '1'
// Diagnostics: NO_CLASSIFIER=1 disables the classifier path entirely; NO_COUNTERS=1 disables
// the cross-exercise strict-counter path. Each mismatch also records which path raised it.
const NO_CLASSIFIER = process.env.NO_CLASSIFIER === '1'
const NO_COUNTERS = process.env.NO_COUNTERS === '1'
const EXT = new Set(['pushup', 'dumbbell_side_bend', 'dumbbell_bent_over_row'])
// LiveWorkoutPage's EXTENDED_CLASSIFIER_* values (overridable for sweeps)
const EXT_CONF = Number(process.env.EXT_CONF ?? 0.6)
const EXT_FRAMES = Number(process.env.EXT_FRAMES ?? 45)

function runVideo(v) {
  const ex = SELECT || APP_KEY[v.exercise]
  const def = EXERCISE_DEFS[ex]
  const raw = readFileSync(new URL(`${v.id}.bin`, BIN))
  const buf = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4)

  const lenient = new RepCounter(def.startPhase)
  const strict = new RepCounter(def.startPhase, 6, { strictPhaseOnly: true })
  // NO_PROBES=1 → previous behaviour (original deadlift/curl defs as "other" counters)
  const useProbes = EXT.has(ex) && process.env.NO_PROBES !== '1'
  const otherDef = (k) => (useProbes && MISMATCH_PROBE_DEFS[k]) || EXERCISE_DEFS[k]
  const others = new Map(Object.keys(EXERCISE_DEFS).filter((k) => k !== ex && !(BASELINE && NEW_KEYS.has(k)))
    .map((k) => [k, new RepCounter(otherDef(k).startPhase, 6, { strictPhaseOnly: true })]))
  const counts = {}, latest = {}
  let mismatch = false, mismatchType = null, mismatchFrames = 0, firstMismatchType = null, firstMismatchFrame = null
  let disagree = 0, agree = 0, tracked = 0, source = null, firstSource = null
  const reps = []                // { frame, errors: [...] }
  let repErrors = new Set()      // smoothed errors shown since last rep completed
  const rawErrorFrames = {}      // error key → frames flagged (raw)
  const meta = {}

  // Feed each frame enough times to emulate 30 fps; LOOP_S=<seconds> replays short clips
  // the way file mode does (<video loop>).
  const repeat = Math.max(1, Math.round(30 / (v.fps || 15)))
  const loopFrames = process.env.LOOP_S ? Math.max(v.frames, Math.ceil(Number(process.env.LOOP_S) * (v.fps || 15))) : v.frames
  const clsHist = {}
  for (let ff = 0; ff < loopFrames; ff++) {
    const f = ff % v.frames
    if (Number.isNaN(buf[f * 33 * 8])) continue   // no pose → LiveWorkoutPage returns early
    const angles = calculateAllAngles(toPoints(buf, f, 0), toPoints(buf, f, 4))
    for (let rep = 0; rep < repeat; rep++) {
      tracked++
      const { phase, states } = determinePhase(angles, def)
      if (phase === 'open' && typeof angles.trunkInclineDeg === 'number') meta.repStartTrunkInclineDeg = angles.trunkInclineDeg
      const rawErrors = (RICH_ERROR_EXERCISES.has(ex) || process.env.FORCE_RICH === ex)
        ? detectErrors(angles, ex, null, meta)
        : getErrorsFromPhase(states, phase, def)
      rawErrors.forEach((e) => { rawErrorFrames[e.key] = (rawErrorFrames[e.key] || 0) + 1 })

      const before = lenient.count
      lenient.update(phase)
      strict.update(phase)

      let bestOther = null, bestOtherCount = 0
      others.forEach((c, k) => {
        c.update(determinePhase(angles, otherDef(k)).phase)
        if (c.count > bestOtherCount) { bestOtherCount = c.count; bestOther = k }
      })
      const counterMismatch = !NO_COUNTERS && strict.count === 0 && tracked >= MISMATCH_GRACE_FRAMES && bestOtherCount >= MISMATCH_MIN_REPS
      const counterHasPriority = EXT.has(ex) && counterMismatch && process.env.NO_PROBES !== '1'
      if (strict.count > 0) { mismatch = false; mismatchType = null }
      else if (counterMismatch) { if (!mismatch) source = 'counter'; mismatch = true; mismatchType = bestOther }

      if (!NO_CLASSIFIER && strict.count === 0 && CLASSIFIER_SUPPORTED_EXERCISES.has(ex) && !(NO_EXT_CLASSIFIER && EXT.has(ex))) {
        const p = classifyExercise(angles, ex)
        if (p) { const k = p.confidence >= (EXT.has(ex) ? EXT_CONF : CLASSIFIER_CONFIDENCE_MIN) ? p.label : 'low_conf'; clsHist[k] = (clsHist[k] || 0) + 1 }
        const confMin = EXT.has(ex) ? EXT_CONF : CLASSIFIER_CONFIDENCE_MIN
        const disagreeFrames = EXT.has(ex) ? EXT_FRAMES : CLASSIFIER_DISAGREE_FRAMES
        if (p && p.confidence >= confMin) {
          if (p.label !== ex) {
            disagree++; agree = 0
            if (disagree >= disagreeFrames && !counterHasPriority) { if (!mismatch) source = 'classifier'; mismatch = true; mismatchType = p.label }
          } else {
            agree++; disagree = 0
            if (agree >= CLASSIFIER_AGREE_FRAMES && !counterHasPriority) { mismatch = false; mismatchType = null }
          }
        }
      }
      if (mismatch) { mismatchFrames++; firstMismatchType ??= mismatchType; firstMismatchFrame ??= tracked / repeat; firstSource ??= source }

      const cur = new Set(rawErrors.map((e) => e.key))
      rawErrors.forEach((e) => { latest[e.key] = e })
      for (const key of new Set([...Object.keys(counts), ...cur])) {
        counts[key] ??= { streak: 0, clear: 0, shown: false }
        const c = counts[key]
        if (cur.has(key)) { c.streak++; c.clear = 0; if (c.streak >= SHOW_FRAMES) c.shown = true }
        else { c.clear++; c.streak = 0; if (c.clear >= CLEAR_FRAMES) delete counts[key] }
      }
      Object.entries(counts).forEach(([k, c]) => { if (c.shown) repErrors.add(k) })

      if (lenient.count > before) {
        reps.push({ frame: f, errors: [...repErrors] })
        repErrors = new Set()
      }
    }
  }
  return {
    id: v.id, exercise: v.exercise, quality: v.quality, view: v.view, subject: v.subject,
    reps: lenient.count, strictReps: strict.count, repDetails: reps,
    selected: ex, mismatchFraction: tracked ? mismatchFrames / tracked : 0, firstMismatchType, firstMismatchFrame, firstSource,
    rawErrorFrames, trackedFrames: tracked / repeat, clsHist, finalMismatchType: mismatch ? mismatchType : null,
  }
}

const results = index.filter((v) => APP_KEY[v.exercise] && (!only || only.has(v.exercise)) && APP_KEY[v.exercise] !== SELECT).map(runVideo)
writeFileSync(new URL(`./${OUT}`, import.meta.url), JSON.stringify(results))
console.log(`validated ${results.length} videos -> ${OUT}`)
