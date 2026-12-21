// Synthetic angle-sequence simulator for the exercise mismatch / rep-counting logic.
// Feeds generated angle time-series through the REAL app code (poseEngine.js,
// exerciseDefinitions.js, errorDetection3D.js, exerciseClassifier.js) — no
// reimplementation, so results reflect exactly what the browser would do.
//
// Run with: node scripts/simulate-exercises.mjs

import { EXERCISE_DEFS } from '../src/utils/exerciseDefinitions.js'
import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { determinePhase, RepCounter, widenExerciseDef } from '../src/utils/poseEngine.js'
import { classifyExercise, _setModelForTesting, CLASSIFIER_SUPPORTED_EXERCISES } from '../src/utils/exerciseClassifier.js'

const FRAMES_PER_HALF_REP = 15 // smooth interpolation steps between phases
const HOLD_FRAMES = 10 // frames held at each phase target — real reps dwell near the peak/bottom for a few frames, they don't instantly bounce through it
const REPS_TO_SIMULATE = 3
const MISMATCH_MIN_REPS = 2 // matches LiveWorkoutPage.jsx

// A "clean, doing nothing else" baseline — every angle calculateAllAngles() can
// produce, held at a neutral standing value. Each exercise's generator only moves
// the specific fields its own definition cares about; everything else stays here,
// exactly like a real person who is ONLY doing one exercise at a time.
function neutralAngles() {
  return {
    leftKneeAngle: 172, rightKneeAngle: 172, avgKneeAngle: 172,
    leftHipAngle: 170, rightHipAngle: 170, avgHipAngle: 170,
    leftElbowAngle: 165, rightElbowAngle: 165, avgElbowAngle: 165,
    leftShoulderAbductionAngle: 15, rightShoulderAbductionAngle: 15, avgShoulderAbductionAngle: 15,
    leftShoulderElevationAngle: 15, rightShoulderElevationAngle: 15, avgShoulderElevationAngle: 15,
    spineAngle: 172, shoulderTilt: 2, trunkForwardLeanDeg: 5, hipShoulderLateralDeg: 3,
  }
}

function lerp(a, b, t) { return a + (b - a) * t }

// Simple seeded PRNG so noisy runs are reproducible, not flaky.
let _seed = 42
function rand() { _seed = (_seed * 1103515245 + 12345) & 0x7fffffff; return _seed / 0x7fffffff }
function jitter(stdDeg) { return (rand() * 2 - 1) * stdDeg } // uniform approximation of landmark noise

const NUMERIC_FIELDS = Object.keys(neutralAngles())
function addNoise(snap, stdDeg) {
  if (!stdDeg) return snap
  const out = { ...snap }
  NUMERIC_FIELDS.forEach((f) => { out[f] = snap[f] + jitter(stdDeg) })
  return out
}

// One exercise's full phase-spec object -> angle values at that phase (target exactly).
function phaseAngles(def, phaseName) {
  const out = {}
  const phase = def.phases[phaseName]
  if (!phase) return out
  for (const [prop, spec] of Object.entries(phase)) out[prop] = spec.target
  return out
}

/** Generate REPS_TO_SIMULATE clean reps of `exerciseType`, as an array of angle snapshots.
 * noiseDeg > 0 adds per-frame jitter to every field, approximating real landmark noise. */
function generateRepSequence(exerciseType, noiseDeg = 0) {
  const def = EXERCISE_DEFS[exerciseType]
  const start = def.startPhase
  const other = start === 'open' ? 'closed' : 'open'
  const startVals = phaseAngles(def, start)
  const otherVals = phaseAngles(def, other)
  const fields = Object.keys({ ...startVals, ...otherVals })

  const frames = []
  const snapFor = (vals) => {
    const snap = neutralAngles()
    fields.forEach((f) => { snap[f] = vals[f] ?? neutralAngles()[f] })
    return addNoise(snap, noiseDeg)
  }
  const pushHold = (vals, n) => { for (let i = 0; i < n; i++) frames.push(snapFor(vals)) }
  const pushInterp = (fromVals, toVals) => {
    for (let i = 1; i <= FRAMES_PER_HALF_REP; i++) {
      const t = i / FRAMES_PER_HALF_REP
      const snap = neutralAngles()
      fields.forEach((f) => {
        const a = fromVals[f] ?? neutralAngles()[f]
        const b = toVals[f] ?? neutralAngles()[f]
        snap[f] = lerp(a, b, t)
      })
      frames.push(addNoise(snap, noiseDeg))
    }
  }
  // hold start, ramp to other, hold there, ramp back — one rep per cycle. The hold
  // phases matter: a real rep dwells near the peak/bottom for several frames, which
  // is what lets the 6-frame/70%-majority debounce actually confirm a phase.
  pushHold(startVals, HOLD_FRAMES)
  for (let r = 0; r < REPS_TO_SIMULATE; r++) {
    pushInterp(startVals, otherVals)
    pushHold(otherVals, HOLD_FRAMES)
    pushInterp(otherVals, startVals)
    pushHold(startVals, HOLD_FRAMES)
  }
  return frames
}

function simulateSelfRecognition(exerciseType) {
  const def = EXERCISE_DEFS[exerciseType]
  const counter = new RepCounter(def.startPhase)
  const frames = generateRepSequence(exerciseType)
  frames.forEach((angles) => {
    const { phase } = determinePhase(angles, def)
    counter.update(phase)
  })
  return counter.count
}

/** The actual cross-check logic from LiveWorkoutPage.jsx, replicated exactly —
 * including the strict self-counter used only for mismatch-suppression, and the
 * low-FPS widening path (+5° on every field) that the lenient counter can hit but
 * the strict counter must NOT — a real bug found via live testing that this
 * simulator originally missed entirely (it never modeled widening). */
function simulateCrossCheck(selectedType, actualType, noiseDeg = 0, simulateLowFps = false) {
  const baseDef = EXERCISE_DEFS[selectedType]
  const effectiveDef = simulateLowFps ? widenExerciseDef(baseDef, 5) : baseDef

  const selectedCounter = new RepCounter(baseDef.startPhase) // lenient, display-only — uses effectiveDef
  const selectedStrictCounter = new RepCounter(baseDef.startPhase, 6, { strictPhaseOnly: true }) // must use baseDef, never widened
  const otherCounters = new Map()
  Object.keys(EXERCISE_DEFS).forEach((key) => {
    if (key === selectedType) return
    otherCounters.set(key, new RepCounter(EXERCISE_DEFS[key].startPhase, 6, { strictPhaseOnly: true }))
  })

  const frames = generateRepSequence(actualType, noiseDeg) // person is actually doing `actualType`
  let mismatchFired = false
  let detectedAs = null

  for (const angles of frames) {
    const { phase: selPhase } = determinePhase(angles, effectiveDef)
    selectedCounter.update(selPhase)
    const { phase: strictPhase } = determinePhase(angles, baseDef)
    selectedStrictCounter.update(strictPhase)

    let bestOther = null, bestCount = 0
    otherCounters.forEach((counter, otherType) => {
      const { phase } = determinePhase(angles, EXERCISE_DEFS[otherType])
      counter.update(phase)
      if (counter.count > bestCount) { bestCount = counter.count; bestOther = otherType }
    })

    if (selectedStrictCounter.count > 0) {
      mismatchFired = false // real app clears on a STRICTLY-confirmed selected-exercise rep
      detectedAs = null
    } else if (bestCount >= MISMATCH_MIN_REPS) {
      mismatchFired = true
      detectedAs = bestOther
    }
  }
  return {
    mismatchFired, detectedAs,
    selectedCount: selectedCounter.count, selectedStrictCount: selectedStrictCounter.count,
    otherCounts: Object.fromEntries([...otherCounters].map(([k, c]) => [k, c.count])),
  }
}

async function main() {
  const types = Object.keys(EXERCISE_DEFS)

  console.log('='.repeat(70))
  console.log('TEST 1 — Self-recognition (each exercise vs its own clean reps)')
  console.log('='.repeat(70))
  const selfResults = {}
  for (const t of types) {
    const count = simulateSelfRecognition(t)
    selfResults[t] = count
    const ok = count === REPS_TO_SIMULATE
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${t.padEnd(24)} counted ${count}/${REPS_TO_SIMULATE} reps`)
  }

  const scenarios = [
    { noiseDeg: 0, lowFps: false, label: 'noise=±0°, normal FPS' },
    { noiseDeg: 8, lowFps: false, label: 'noise=±8°, normal FPS' },
    { noiseDeg: 0, lowFps: true,  label: 'noise=±0°, LOW FPS (selected def widened +5°)' },
    { noiseDeg: 8, lowFps: true,  label: 'noise=±8°, LOW FPS (selected def widened +5°)' },
  ]
  for (const { noiseDeg, lowFps, label } of scenarios) {
    console.log('\n' + '='.repeat(70))
    console.log(`TEST 2 — Cross-exercise mismatch (${label})`)
    console.log('='.repeat(70))
    let passCount = 0, failCount = 0
    const failures = []
    for (const selected of types) {
      for (const actual of types) {
        if (selected === actual) continue
        const r = simulateCrossCheck(selected, actual, noiseDeg, lowFps)
        const correct = r.mismatchFired && r.detectedAs === actual
        if (correct) {
          passCount++
        } else {
          failCount++
          failures.push({ selected, actual, ...r })
        }
      }
    }
    console.log(`\n${passCount} pairs correctly flagged, ${failCount} pairs FAILED (out of ${passCount + failCount})\n`)
    if (failures.length) {
      console.log('FAILURES (selected exercise, what person actually did, what happened instead):')
      failures.forEach((f) => {
        const why = f.selectedStrictCount > 0
          ? `selected exercise's STRICT counter falsely hit ${f.selectedStrictCount} reps from this motion (never flagged)`
          : f.mismatchFired
            ? `flagged as "${f.detectedAs}" instead of "${f.actual}"`
            : `no exercise reached ${MISMATCH_MIN_REPS} reps (otherCounts: ${JSON.stringify(f.otherCounts)})`
        console.log(`  selected=${f.selected.padEnd(24)} actual=${f.actual.padEnd(24)} -> ${why}`)
      })
    }
  }

  console.log('\n' + '='.repeat(70))
  console.log('TEST 3 — Classifier on synthetic "clean" closed-phase snapshot (each exercise judged by its own model)')
  console.log('='.repeat(70))
  const readModel = (f) => JSON.parse(readFileSync(fileURLToPath(new URL(`../src/utils/${f}`, import.meta.url)), 'utf-8'))
  _setModelForTesting(readModel('exerciseClassifierModel.json'))   // one unified model (train_classifier_unified.py)
  for (const t of [...CLASSIFIER_SUPPORTED_EXERCISES]) {
    const def = EXERCISE_DEFS[t]
    if (!def) { console.log(`SKIP  ${t} — no EXERCISE_DEFS entry (not applicable)`); continue }
    const snap = { ...neutralAngles(), ...phaseAngles(def, 'closed') }
    const pred = classifyExercise(snap, t)
    const ok = pred && pred.label === t
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${t.padEnd(24)} predicted=${pred ? pred.label : 'null'} conf=${pred ? pred.confidence.toFixed(2) : '-'}`)
  }
}

main()
