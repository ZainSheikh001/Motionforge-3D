// Timed fault-injection cases for live-feedback latency, shared by scripts/latency-harness.mjs
// and tests/liveFeedbackLatency.test.mjs. Each case runs a synthetic trajectory through the REAL
// movementSession and measures, from fault onset:
//   joint  — first frame an expected joint is red
//   error  — first frame the error is in the shown list
//   cue    — first frame it is THE cue the panel shows
// and which rep the error was recorded in.
//
// kind 'movement' — a fault during the movement (the latency targets apply)
//      'event'    — known only at a moment: a short rep at its turnaround, a start position
//                   once it has been held (START_HOLD_MS) — reported separately
import { simulate } from './exerciseSim.mjs'
import { createMovementSession } from '../../src/utils/movementSession.js'

const TORSO = [11, 12, 23, 24]
export const CASES = [
  { name: 'Squat — knees cave in from mid-descent of rep 2', ex: 'squat', yaw: 0,
    seg: { exercise: 'squat', reps: 4, fault: 'knee_valgus_step', faultRep: 1, faultStart: 0.15, restMs: 300 },
    keys: ['knee_valgus'], joints: [25, 26, 27, 28], rep: 1 },
  { name: 'Squat — rep 2 too shallow (cue at the turnaround)', ex: 'squat', yaw: 0, onset: 'turnaround',
    seg: { exercise: 'squat', reps: 4, depthRep: { 1: 0.62 }, restMs: 300 },
    keys: ['range', 'partial'], joints: [25, 26], rep: 1 },
  { name: 'Curl — elbows drift forward on the way up, rep 1', ex: 'dumbbell_bicep_curl', yaw: 0,
    seg: { exercise: 'dumbbell_bicep_curl', reps: 3, fault: 'elbow_drift_step', faultRep: 0, faultStart: 0.25, restMs: 300 },
    keys: ['upper_arm_swing', 'elbow_drift', 'arm_raise'], joints: [11, 12, 13, 14], rep: 0 },
  { name: 'Curl — starts with elbows already forward', ex: 'dumbbell_bicep_curl', yaw: 0, onset: 'start',
    seg: { exercise: 'dumbbell_bicep_curl', reps: 3, fault: 'elbows_forward_start', restMs: 300 },
    keys: ['upper_arm_swing', 'elbow_drift', 'start_position'], joints: [11, 12, 13, 14], rep: 0 },
  { name: 'Row — stands up mid-pull, rep 2', ex: 'dumbbell_bent_over_row', yaw: 45,
    seg: { exercise: 'dumbbell_bent_over_row', reps: 4, fault: 'stand_up_step', faultRep: 1, faultStart: 0.25, restMs: 300 },
    keys: ['too_upright', 'standing_up', 'upright_standing', 'torso_swing'], joints: TORSO, rep: 1 },
  { name: 'Row — arms go out sideways with the hinge held, rep 2', ex: 'dumbbell_bent_over_row', yaw: 45,
    seg: { exercise: 'dumbbell_bent_over_row', reps: 4, fault: 'arm_sideways_step', faultRep: 1, faultStart: 0.2, restMs: 300 },
    keys: ['elbow_wide', 'reverse_fly'], joints: [11, 12, 13, 14], rep: 1 },
  { name: 'Push-up — hips sag on the way down, rep 3', ex: 'pushup', yaw: 90,
    seg: { exercise: 'pushup', reps: 5, fault: 'hip_sag', faultRep: 2, faultStart: 0.15, restMs: 300 },
    keys: ['hip_sag'], joints: [23, 24], rep: 2 },
  { name: 'Deadlift — arms bend mid-rep 2', ex: 'deadlift', yaw: 90,
    seg: { exercise: 'deadlift', reps: 4, fault: 'arms_curl_step', faultRep: 1, faultStart: 0.3, restMs: 300 },
    keys: ['elbows_bent', 'arms_working'], joints: [13, 14], rep: 1 },
  { name: 'Hip thrust — knees straighten mid-rep 2', ex: 'hip_thrust', yaw: 90,
    seg: { exercise: 'hip_thrust', reps: 4, fault: 'knees_extend_step', faultRep: 1, faultStart: 0.3, restMs: 300 },
    keys: ['knees_extending'], joints: [25, 26], rep: 1 },
  { name: 'Side bend — leans forward mid-rep 2', ex: 'dumbbell_side_bend', yaw: 0,
    seg: { exercise: 'dumbbell_side_bend', reps: 4, fault: 'forward_lean_step', faultRep: 1, faultStart: 0.2, restMs: 300 },
    keys: ['forward_lean', 'forward_lean_abs', 'forward_hinge'], joints: TORSO, rep: 1 },
]

const match = (key, keys) => keys.some((k) => key === k || key.startsWith(`${k}_`) || key.startsWith(k))

export const kindOf = (c) => (c.onset ? 'event' : 'movement')

export function runCase(c, fps) {
  const frames = simulate([c.seg], { fps, yaw: c.yaw })
  const s = createMovementSession(c.ex)
  let onset = null
  if (c.onset === 'start') onset = frames[0].t
  else if (c.onset === 'turnaround') {
    const inRep = frames.filter((f) => f.rep === c.rep)
    onset = inRep.reduce((best, f) => (f.ph > best.ph ? f : best), inRep[0]).t
  } else onset = frames.find((f) => f.faultOn)?.t
  let tJoint = null, tErr = null, tCue = null
  const attempts = []
  const procMs = []
  for (const f of frames) {
    const t0 = performance.now()
    const fr = f.angles ? s.onFrame(f.angles, f.visibility, f.t) : s.onNoPose(f.t)
    procMs.push(performance.now() - t0)
    for (const r of fr.newReps ?? []) attempts.push(r)
    if (f.t < onset || !f.angles) continue
    if (tJoint == null && c.joints.some((j) => fr.jointStates?.[j] === 'off')) tJoint = f.t
    if (tErr == null && fr.errors?.some((e) => match(e.key, c.keys))) tErr = f.t
    if (tCue == null && fr.cue && match(fr.cue.key, c.keys)) tCue = f.t
  }
  attempts.push(...s.summary(frames.at(-1).t).flushed)
  const firstRepWithErr = attempts.findIndex((r) => (r.errors_detected ?? []).some((k) => match(k, c.keys)))
  const lat = (x) => (x == null ? null : Math.round(x - onset))
  return { joint: lat(tJoint), error: lat(tErr), cue: lat(tCue), attributedRep: firstRepWithErr, expectedRep: c.rep,
    procP95: procMs.sort((a, b) => a - b)[Math.floor(0.95 * (procMs.length - 1))] }
}

/** Near-threshold jitter: squat held at the bottom while trunk incline (limit 71°) jitters.
 *   centred — ±2° around the limit every other frame: a borderline value; may show at most
 *             once and must not flicker on/off
 *   over    — 3° past the limit with a dip below it every 4th frame (landmark noise): shown
 *             once, stays shown
 *  Counted over the 600 ms jitter window. */
export function jitterCase(fps, variant) {
  const frames = simulate([{ exercise: 'squat', reps: 2, holdBottomMs: 1600, restMs: 300 }], { fps })
  const s = createMovementSession('squat')
  let rises = 0, falls = 0, prev = false
  const start = frames.find((f) => f.rep === 1 && f.ph >= 0.999)?.t
  for (const f of frames) {
    let a = f.angles
    const k = start == null ? -1 : Math.floor((f.t - start) / (1000 / fps))
    const inWin = start != null && f.t >= start && f.t < start + 600
    if (inWin) a = { ...a, trunkInclineDeg: variant === 'centred' ? 71 + (k % 2 ? 2 : -2) : 74 + (k % 4 === 3 ? -4.5 : 0) }
    const fr = s.onFrame(a, f.visibility, f.t)
    const on = fr.errors.some((e) => e.key === 'forward_lean')
    // count while the jitter lasts (the clear CLEAR_MS after it ends is correct, not flicker)
    if (inWin) { if (on && !prev) rises++; if (!on && prev) falls++ }
    prev = on
  }
  return { rises, falls }
}

