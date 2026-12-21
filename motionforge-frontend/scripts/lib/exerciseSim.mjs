// Parametric exercise trajectories with injectable faults → frames the app processes
// ({ angles, visibility, t }), built with syntheticPose.mjs + the real calculateAllAngles().
//
//   frames = simulate([{ exercise: 'dumbbell_bicep_curl', reps: 3, fault: 'body_swing' }, ...], opts)
//
// A segment is { exercise | movement, reps, repMs, holdBottomMs, holdTopMs, depth (0–1),
// bounce, fault, faultRep, faultStart, arms ('both'|'alternate'|'left'|'right'), restMs }. Movements that aren't
// selectable exercises (front_raise, lateral_raise, leg_raise, jumping_jack, arm_wave,
// walk, stand, rest, reach, sway, fidget, get_down, stand_up_plank, hinge_down, hinge_up,
// camera_adjust) use the same shape.
// opts = { fps, yaw, mirror, noise, seed, vis, dropFrames: [[fromMs, toMs]] }

import { buildLandmarks } from './syntheticPose.mjs'
import { calculateAllAngles } from '../../src/utils/angleCalculator3D.js'

const lerp = (a, b, t) => a + (b - a) * t
const ease = (x) => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, x)))

/** Phase 0 → 1 → 0 over a rep, with optional holds and a bounce at the bottom. */
function repPhase(u, seg) {
  const total = seg.repMs + (seg.holdBottomMs ?? 0) + (seg.holdTopMs ?? 0)
  const tMs = u * total
  const down = seg.repMs / 2
  const depth = seg.depth ?? 1
  if (tMs < (seg.holdTopMs ?? 0)) return 0
  let x = tMs - (seg.holdTopMs ?? 0)
  if (x < down) return depth * ease(x / down)
  x -= down
  if (x < (seg.holdBottomMs ?? 0)) {
    if (seg.bounce) return depth * (1 - 0.18 * Math.sin(Math.PI * x / (seg.holdBottomMs ?? 1)))
    return depth
  }
  x -= seg.holdBottomMs ?? 0
  return depth * (1 - ease(x / down))
}

const arms = (l, r) => ({ left: l, right: r })
const both = (a) => arms({ ...a }, { ...a })

/** Pose of each exercise at phase ph (0 = start, 1 = working end). */
const POSES = {
  squat: (ph, f) => ({
    torsoPitch: lerp(5, f === 'excess_lean' ? 82 : 36, ph),
    legs: both({ hipFlex: lerp(2, 90, ph), knee: lerp(4, 108, ph), abd: 6,
      valgus: f === 'knee_valgus' ? 0.09 * ph : f === 'knee_valgus_step' ? 0.1 : 0, heelLift: f === 'heel_lift' ? 0.16 * ph : 0 }),
    arms: both({ flex: 70, abd: 5, elbow: 20 }),
  }),
  deadlift: (ph, f) => {
    const pitch = lerp(3, 72, ph)
    return {
      torsoPitch: pitch,
      legs: both({ hipFlex: lerp(0, 18, ph), knee: lerp(5, f === 'squat_depth' ? 130 : 32, ph) }),
      arms: both({ flex: pitch, abd: 4, elbow: f === 'arms_curl' ? 110 * ph : f === 'arms_curl_step' ? 110 : 5 }),
    }
  },
  dumbbell_bicep_curl: (ph, f, side) => {
    const a = { flex: 3, abd: 6, elbow: lerp(15, 100, ph) }   // elbow 165° → 80° (good-rep median peak 82°)
    if (f === 'elbow_drift') a.flex = lerp(3, 58, ph)
    if (f === 'elbow_drift_step' || f === 'elbows_forward_start') a.flex = 58
    if (f === 'elbow_flare') a.abd = lerp(6, 52, ph)
    if (f === 'front_raise_arm') Object.assign(a, { flex: lerp(3, 95, ph), elbow: 10 })
    return { arm: a, side,
      torsoPitch: f === 'body_swing' ? lerp(0, -22, ph) : 0,
      shrug: f === 'shrug' ? 0.09 * ph : 0,
      legs: f === 'squat_legs' ? both({ hipFlex: lerp(2, 80, ph), knee: lerp(4, 100, ph) }) : undefined }
  },
  hip_thrust: (ph, f) => ({
    rootPitch: -82,
    legs: both({ hipFlex: lerp(70, 26, ph), knee: f === 'knees_extend_step' ? 6 : 95 }),   // hip ~110° → ~154° (good-rep median top 153°)
    arms: both({ flex: 20, abd: 25, elbow: 20 }),
  }),
  pushup: (ph, f) => ({
    rootPitch: 88,
    // pike = hips up (torso and legs both angled down from the hips), sag = hips dropped
    torsoPitch: f === 'hip_pike' ? 32 : f === 'hip_sag' ? -16 : 0,
    legs: both({ hipFlex: f === 'hip_pike' ? 32 : f === 'hip_sag' ? -16 : 0, knee: f === 'knees_down' ? 95 : 3 }),
    arms: both({ flex: lerp(88, 45, ph), abd: f === 'elbow_flare' ? 110 : 8, elbow: lerp(20, 83, ph) }),   // 160° → 97°; flare reads ~109° avgShoulderAbductionAngle = real bad-form push-up p95 (108°; good p95 91°)
  }),
  dumbbell_side_bend: (ph, f, side, rep) => ({
    sideBend: (rep % 2 ? -1 : 1) * lerp(0, 20, ph),   // good-rep median 19°
    torsoPitch: f === 'forward_lean' ? lerp(3, 40, ph) : f === 'forward_lean_step' ? 42 : 3,
    arms: both({ flex: 0, abd: f === 'arm_drift' ? lerp(5, 70, ph) : 5, elbow: f === 'elbow_curl' ? lerp(10, 120, ph) : 8 }),
  }),
  dumbbell_bent_over_row: (ph, f, side) => {
    const pitch = f === 'stand_up' ? lerp(55, 5, ph) : f === 'stand_up_step' ? 6 : 55
    const a = { flex: lerp(pitch, pitch - 52, ph), abd: 12, elbow: lerp(5, 92, ph) }
    if (f === 'arm_forward') Object.assign(a, { flex: lerp(pitch, pitch + 70, ph), elbow: lerp(5, 40, ph) })
    if (f === 'arm_sideways') Object.assign(a, { flex: lerp(pitch, 5, ph), abd: lerp(12, 85, ph), elbow: lerp(5, 60, ph) })
    if (f === 'arm_sideways_step') Object.assign(a, { flex: 5, abd: 85 })
    if (f === 'wrist_forward') Object.assign(a, { flex: lerp(pitch, pitch - 20, ph), elbow: lerp(5, 150, ph) })
    if (f === 'arm_circle') Object.assign(a, { flex: pitch + 50 * Math.sin(2 * Math.PI * ph), abd: 12 + 45 * (1 - Math.cos(2 * Math.PI * ph)), elbow: 30 })
    return { arm: a, side, torsoPitch: pitch, legs: both({ hipFlex: 18, knee: 22 }) }
  },
  // dumbbell shoulder press (2026-12-05): dumbbells at the shoulders (elbow ~90°, upper arm out ~55°) → arms
  // overhead (elbow ~165°), forearms vertical (bendUp) — dataset good reps 85° → 162°, abduction ~60° → ~10°
  dumbbell_shoulder_press: (ph, f, side) => {
    const a = { flex: lerp(30, 170, ph), abd: lerp(70, 10, ph), elbow: lerp(90, 15, ph), bendUp: true }
    // elbows flared: upper arms stay out at shoulder height while the forearms press up and out (abduction ~75°)
    if (f === 'elbow_flare') Object.assign(a, { flex: lerp(10, 15, ph), abd: lerp(80, 100, ph), elbow: lerp(90, 20, ph) })
    return { arm: a, side,
      torsoPitch: f === 'back_arch' ? lerp(0, -28, ph) : 0,
      shrug: f === 'shrug' ? 0.15 * ph : 0,
      legs: f === 'leg_drive' ? both({ hipFlex: lerp(2, 25, ph), knee: lerp(4, 45, ph) }) : undefined }
  },
}

/** Non-selectable movements (for wrong-exercise naming tests). */
const MOVES = {
  front_raise: (ph) => ({ arms: both({ flex: lerp(3, 95, ph), abd: 5, elbow: 8 }) }),
  lateral_raise: (ph) => ({ arms: both({ flex: 0, abd: lerp(6, 88, ph), elbow: 10 }) }),
  leg_raise: (ph) => ({ legs: arms({ hipFlex: lerp(0, 75, ph), knee: 5 }, { hipFlex: 0, knee: 4 }) }),
  jumping_jack: (ph) => ({ arms: both({ flex: 0, abd: lerp(10, 160, ph), elbow: 10 }), legs: both({ abd: lerp(3, 22, ph), knee: 8 }) }),
  arm_wave: (ph, rep) => ({ arms: arms({ flex: 40 + 50 * Math.sin(6.28 * ph + rep), abd: 30 + 40 * Math.sin(9.4 * ph), elbow: 40 + 40 * Math.sin(12.5 * ph) },
    { flex: 30 + 60 * Math.cos(6.28 * ph), abd: 20 + 50 * Math.sin(7 * ph + 1), elbow: 60 }) }),
  walk: (ph) => ({ legs: arms({ hipFlex: 25 * Math.sin(2 * Math.PI * ph), knee: 20 + 20 * Math.max(0, Math.sin(2 * Math.PI * ph)) },
    { hipFlex: -25 * Math.sin(2 * Math.PI * ph), knee: 20 + 20 * Math.max(0, -Math.sin(2 * Math.PI * ph)) }),
    arms: arms({ flex: -20 * Math.sin(2 * Math.PI * ph), elbow: 20 }, { flex: 20 * Math.sin(2 * Math.PI * ph), elbow: 20 }) }),
  stand: () => ({}),
  // reaching toward the screen / End button: one arm out, a slight lean, knees just soft
  reach: (ph) => ({ torsoPitch: 12 * Math.sin(Math.PI * ph), legs: both({ hipFlex: 8 * Math.sin(Math.PI * ph), knee: 4 + 10 * Math.sin(Math.PI * ph) }),
    arms: arms({ flex: 10, elbow: 15 }, { flex: 15 + 70 * Math.sin(Math.PI * ph), abd: 10, elbow: 40 - 30 * Math.sin(Math.PI * ph) }) }),
  // small weight shifts while standing
  sway: (ph) => ({ torsoPitch: 3 * Math.sin(2 * Math.PI * ph), legs: arms({ hipFlex: 4 + 3 * Math.sin(2 * Math.PI * ph), knee: 6 + 5 * Math.sin(2 * Math.PI * ph) },
    { hipFlex: 4 - 3 * Math.sin(2 * Math.PI * ph), knee: 6 - 5 * Math.sin(2 * Math.PI * ph) }), arms: both({ flex: 5, elbow: 15 }) }),
  // getting ready: one hand up to the face / hair / phone and back (not rhythmic)
  fidget: (ph) => ({ arms: arms({ flex: 8, elbow: 15 }, { flex: 30 + 35 * Math.sin(Math.PI * ph), abd: 20, elbow: 20 + 110 * Math.sin(Math.PI * ph) }) }),
  // standing → plank (knees bend on the way down) and back
  get_down: (ph) => ({ rootPitch: 88 * ph, legs: both({ hipFlex: 50 * Math.sin(Math.PI * ph), knee: 3 + 80 * Math.sin(Math.PI * ph) }),
    arms: both({ flex: 88 * ph, abd: 8, elbow: 20 }) }),
  stand_up_plank: (ph) => ({ rootPitch: 88 * (1 - ph), legs: both({ hipFlex: 50 * Math.sin(Math.PI * ph), knee: 3 + 80 * Math.sin(Math.PI * ph) }),
    arms: both({ flex: 88 * (1 - ph), abd: 8, elbow: 20 }) }),
  // standing → row start (hinged, arms hanging) and back
  hinge_down: (ph) => ({ torsoPitch: lerp(5, 55, ph), legs: both({ hipFlex: 18 * ph, knee: 22 * ph }), arms: both({ flex: lerp(5, 55, ph), abd: 12, elbow: 5 }) }),
  hinge_up: (ph) => ({ torsoPitch: lerp(55, 5, ph), legs: both({ hipFlex: 18 * (1 - ph), knee: 22 * (1 - ph) }),
    arms: both({ flex: lerp(55, 5, ph), abd: 12, elbow: 5 + 12 * Math.sin(Math.PI * ph) }) }),   // weights hang: elbows stay ~straight
  rest: (ph) => ({ torsoPitch: 2 + 2 * Math.sin(6.28 * ph), arms: both({ flex: 5, elbow: 15 + 5 * Math.sin(3 * ph) }) }),
}

function poseFor(seg, ph, rep) {
  const f = seg.fault
  if (seg.movement) return MOVES[seg.movement](ph, rep)
  const ex = seg.exercise
  if (ex === 'dumbbell_bicep_curl' || ex === 'dumbbell_bent_over_row' || ex === 'dumbbell_shoulder_press') {
    const mode = seg.arms ?? 'both'
    const active = mode === 'both' ? ['left', 'right'] : mode === 'alternate' ? [rep % 2 ? 'right' : 'left'] : [mode]
    const rest = POSES[ex](0, null, 'left')
    const pose = { ...rest, arms: both(rest.arm) }
    for (const side of active) {
      const fs = seg.faultSide && seg.faultSide !== side ? null : f
      const p = POSES[ex](ph, fs, side)
      pose.arms[side] = p.arm
      for (const k of ['torsoPitch', 'shrug', 'legs']) if (p[k] !== undefined && (fs || k === 'torsoPitch' || k === 'legs')) pose[k] = p[k]
    }
    if (seg.otherArm) pose.arms[active[0] === 'left' ? 'right' : 'left'] = seg.otherArm(ph)
    delete pose.arm
    return pose
  }
  return POSES[ex](ph, f, null, rep)
}

/** Returns [{ angles|null, visibility, t, label }]. */
export function simulate(segments, opts = {}) {
  const fps = opts.fps ?? 30
  const dt = 1000 / fps
  const frames = []
  let t = 0
  let seed = opts.seed ?? 11
  for (const seg of segments) {
    const reps = seg.reps ?? 1
    const repMs = seg.repMs ?? 2000
    const s0 = { ...seg, repMs }
    const total = repMs + (seg.holdBottomMs ?? 0) + (seg.holdTopMs ?? 0)
    for (let r = 0; r < reps; r++) {
      const s = seg.depthRep?.[r] != null ? { ...s0, depth: seg.depthRep[r] } : s0
      for (let x = 0; x < total; x += dt) {
        const ph = seg.movement ? x / total : repPhase(x / total, s)
        // timed faults: { faultRep, faultStart } → the fault switches on (as a step) in that
        // rep once faultStart of the rep's time has passed, and stays on for the rest of it
        const faultOn = seg.fault != null && (seg.faultRep == null || (r === seg.faultRep && x / total >= (seg.faultStart ?? 0)))
        const sNow = faultOn ? s : { ...s, fault: null, otherArm: seg.faultRep == null ? s.otherArm : undefined }
        const fr = frame(poseFor(sNow, ph, r), t, seg, opts, seed++)
        fr.faultOn = faultOn; fr.rep = r; fr.ph = ph
        frames.push(fr)
        t += dt
      }
    }
    for (let x = 0; x < (seg.restMs ?? 0); x += dt) { frames.push(frame(poseFor({ ...s0, depth: 0, fault: seg.faultRep == null ? seg.fault : null }, 0, 0), t, seg, opts, seed++)); t += dt }
  }
  return frames
}

function frame(pose, t, seg, opts, seed) {
  if (opts.dropFrames?.some(([a, b]) => t >= a && t < b)) return { angles: null, visibility: null, t, label: seg.exercise ?? seg.movement }
  const yaw = typeof opts.yaw === 'function' ? opts.yaw(t) : opts.yaw ?? 0
  const { world, image } = buildLandmarks(pose, { yaw, mirror: opts.mirror, noise: opts.noise, seed, vis: opts.vis ?? seg.vis })
  return { angles: calculateAllAngles(image, world), visibility: image.map((p) => p.visibility), t, label: seg.exercise ?? seg.movement }
}

/** Run frames through a validator; returns { valid, rejected, reasons, events, outs }. */
export function runValidator(validator, frames) {
  const events = []
  const outs = []
  for (const f of frames) {
    const o = f.angles ? validator.onFrame(f.angles, f.visibility, f.t) : validator.onNoPose(f.t)
    events.push(...o.repEvents)
    outs.push(o)
  }
  events.push(...validator.flush(frames.at(-1)?.t ?? 0))
  const reasons = {}
  for (const e of events) if (!e.valid) reasons[e.reason] = (reasons[e.reason] ?? 0) + 1
  return { valid: events.filter((e) => e.valid).length, rejected: events.filter((e) => !e.valid).length, reasons, events, outs }
}
