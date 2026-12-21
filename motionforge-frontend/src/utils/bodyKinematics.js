/**
 * Per-side body-frame kinematics for the movement validator (movementValidator.js).
 *
 * Everything is computed from MediaPipe WORLD landmarks (metric, hip-centred; y points
 * down) in a body frame built from the torso:
 *   t — trunk axis, hip-mid → shoulder-mid ("up the torso")
 *   l — lateral axis, left → right shoulder, made orthogonal to t
 *   f — forward axis (the way the chest faces), t × l, flipped if needed so it agrees
 *       with the face direction (nose relative to the ears). Using the face rather than
 *       the left/right labels keeps flexion vs extension correct for a mirrored camera.
 * Distances are divided by torso length so they don't depend on body size or distance
 * from the camera.
 *
 * Pure: no state, no React. Motion energy (needs the previous frame) lives in the
 * validator instead.
 */
import { LANDMARKS as L } from './constants'

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: (a.z ?? 0) - (b.z ?? 0) })
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z })
const scale = (a, s) => ({ x: a.x * s, y: a.y * s, z: a.z * s })
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })
const norm = (a) => Math.sqrt(dot(a, a))
const unit = (a) => { const n = norm(a); return n < 1e-9 ? null : scale(a, 1 / n) }
const mid = (a, b) => (a && b ? scale(add(a, { ...b, z: b.z ?? 0 }), 0.5) : null)
const DEG = 180 / Math.PI
const pt = (p) => (p ? { x: p.x, y: p.y, z: p.z ?? 0 } : null)

/** Perpendicular distance from point p to the infinite line through a with direction d (unit). */
const distToLine = (p, a, d) => { const v = sub(p, a); return norm(sub(v, scale(d, dot(v, d)))) }

/** Distance from point p to segment ab. */
const distToSegment = (p, a, b) => {
  const ab = sub(b, a); const len2 = dot(ab, ab)
  if (len2 < 1e-12) return norm(sub(p, a))
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / len2))
  return norm(sub(p, add(a, scale(ab, t))))
}

/** Builds the body frame, or null if the torso isn't available. */
export function getBodyFrame(w) {
  const ls = pt(w[L.LEFT_SHOULDER]), rs = pt(w[L.RIGHT_SHOULDER])
  const lh = pt(w[L.LEFT_HIP]), rh = pt(w[L.RIGHT_HIP])
  if (!ls || !rs || !lh || !rh) return null
  const sm = mid(ls, rs), hm = mid(lh, rh)
  const torsoLen = norm(sub(sm, hm))
  const t = unit(sub(sm, hm))
  const lRaw = sub(rs, ls)
  if (!t || torsoLen < 1e-6) return null
  const l = unit(sub(lRaw, scale(t, dot(lRaw, t))))
  if (!l) return null
  let f = cross(t, l)
  const nose = pt(w[L.NOSE]), le = pt(w[L.LEFT_EAR]), re = pt(w[L.RIGHT_EAR])
  if (nose && le && re && dot(sub(nose, mid(le, re)), f) < 0) f = scale(f, -1)
  return { t, l, f, sm, hm, torsoLen }
}

function armFeatures(frame, shoulder, elbow, wrist, ear, outwardSign) {
  const { t, l, f, torsoLen } = frame
  const out = scale(l, outwardSign)
  const down = scale(t, -1)
  const res = {}
  if (shoulder && elbow) {
    const u = sub(elbow, shoulder)
    // Flexion: angle of the upper arm within the body's sagittal plane (0° = hanging by
    // the side, + = forward, − = behind). Undefined when the arm points straight out to
    // the side (no sagittal component), so it's null there.
    // Abduction: angle of the upper arm out of the sagittal plane (+ = outward, max 90°);
    // well defined at any flexion, unlike a frontal-plane angle (push-up arms at 90°).
    const dDown = dot(u, down), dFwd = dot(u, f), dOut = dot(u, out)
    const sag = Math.hypot(dDown, dFwd)
    res.flex = sag / (norm(u) || 1) < 0.25 ? null : Math.atan2(dFwd, dDown) * DEG
    res.abd = Math.atan2(dOut, sag) * DEG
    res.elbowTorsoDist = distToLine(elbow, shoulder, t) / torsoLen
    res.elbowBehind = -dot(u, f) / torsoLen
  }
  if (shoulder && elbow) {
    // Upper arm against WORLD vertical, in the body's forward direction flattened to
    // horizontal: 0° = hanging straight down, + = in front, − = behind. For a hinged
    // row the arm hangs at ~0° whatever the torso angle (unlike torso-relative flexion).
    const u = sub(elbow, shoulder)
    const fH = unit({ x: f.x, y: 0, z: f.z })
    if (fH) res.armWorldFlex = Math.atan2(dot(u, fH), u.y) * DEG   // world y points down
  }
  if (elbow && wrist) {
    // Forearm from straight down (world): ~0° hanging (row pull), ~180° pointing up.
    const fo = sub(wrist, elbow), n = norm(fo)
    if (n > 1e-6) res.forearmFromDown = Math.acos(Math.max(-1, Math.min(1, fo.y / n))) * DEG
    // Forearm tilt TOWARD the midline in the body's frontal plane (shoulder press elbows-in check, 2026-12-08):
    // 0° = forearm along the torso's up axis (wrist stacked over the elbow), + = wrist inside the elbow
    const up = dot(fo, t), inward = -dot(fo, out)
    if (n > 1e-6 && Math.hypot(up, inward) > 1e-6) res.forearmTiltIn = Math.atan2(inward, up) * DEG
  }
  if (shoulder && wrist) {
    const v = sub(wrist, shoulder)
    res.wristHX = v.x / torsoLen
    res.wristHZ = v.z / torsoLen
    res.wristUp = -v.y / torsoLen
  }
  if (shoulder && ear) res.shoulderElevation = dot(sub(ear, shoulder), t) / torsoLen
  return res
}

function legFeatures(frame, hip, knee, ankle, heel, toe, inwardSign, hipAxis) {
  const { torsoLen } = frame
  // Sideways is measured along the hip line, not the shoulder line: in a deep squat the
  // knee travels far forward, and any shoulder/hip misalignment leaked that into "sideways".
  const l = hipAxis ?? frame.l
  const res = {}
  if (hip && knee && ankle) {
    const d = unit(sub(ankle, hip))
    if (d) {
      const v = sub(knee, hip)
      const off = sub(v, scale(d, dot(v, d)))          // knee offset from the hip–ankle line
      const legLen = norm(sub(ankle, hip))
      res.kneeValgus = legLen > 1e-6 ? (dot(off, scale(l, inwardSign)) / legLen) : null
    }
  }
  if (heel && toe) res.heelLift = (toe.y - heel.y) / torsoLen   // y down: heel above toe → +
  return res
}

/**
 * @param w world landmarks (33)
 * @returns flat object of per-side fields (null where unavailable)
 */
export function computeBodyKinematics(w) {
  const keys = [
    'leftShoulderFlexionDeg', 'rightShoulderFlexionDeg',
    'leftShoulderAbductionDeg', 'rightShoulderAbductionDeg',
    'leftElbowTorsoDist', 'rightElbowTorsoDist',
    'leftElbowBehindTorso', 'rightElbowBehindTorso',
    'leftWristHX', 'leftWristHZ', 'rightWristHX', 'rightWristHZ',
    'leftWristUp', 'rightWristUp',
    'leftShoulderElevation', 'rightShoulderElevation',
    'leftKneeValgus', 'rightKneeValgus',
    'leftHeelLift', 'rightHeelLift',
    'leftWristThighDist', 'rightWristThighDist',
    'torsoTwistDeg',
    'leftUpperArmWorldFlexDeg', 'rightUpperArmWorldFlexDeg',
    'leftForearmFromDownDeg', 'rightForearmFromDownDeg',
    'leftForearmTiltInDeg', 'rightForearmTiltInDeg',
    'chestUpDeg', 'kneeAnkleWidthRatio',
  ]
  const out = Object.fromEntries(keys.map((k) => [k, null]))
  if (!w || w.length < 33) return out
  const frame = getBodyFrame(w)
  if (!frame) return out

  const P = (i) => pt(w[i])
  // Right side is +l, so the right arm's outward direction is +l and the left arm's is −l.
  const la = armFeatures(frame, P(L.LEFT_SHOULDER), P(L.LEFT_ELBOW), P(L.LEFT_WRIST), P(L.LEFT_EAR), -1)
  const ra = armFeatures(frame, P(L.RIGHT_SHOULDER), P(L.RIGHT_ELBOW), P(L.RIGHT_WRIST), P(L.RIGHT_EAR), 1)
  // Inward for the left leg is toward the right hip, for the right leg toward the left.
  const hipLine = unit(sub(P(L.RIGHT_HIP), P(L.LEFT_HIP)))
  const ll = legFeatures(frame, P(L.LEFT_HIP), P(L.LEFT_KNEE), P(L.LEFT_ANKLE), P(L.LEFT_HEEL), P(L.LEFT_FOOT_INDEX), 1, hipLine)
  const rl = legFeatures(frame, P(L.RIGHT_HIP), P(L.RIGHT_KNEE), P(L.RIGHT_ANKLE), P(L.RIGHT_HEEL), P(L.RIGHT_FOOT_INDEX), -1, hipLine)

  Object.assign(out, {
    leftShoulderFlexionDeg: la.flex ?? null, rightShoulderFlexionDeg: ra.flex ?? null,
    leftShoulderAbductionDeg: la.abd ?? null, rightShoulderAbductionDeg: ra.abd ?? null,
    leftElbowTorsoDist: la.elbowTorsoDist ?? null, rightElbowTorsoDist: ra.elbowTorsoDist ?? null,
    leftElbowBehindTorso: la.elbowBehind ?? null, rightElbowBehindTorso: ra.elbowBehind ?? null,
    leftWristHX: la.wristHX ?? null, leftWristHZ: la.wristHZ ?? null,
    rightWristHX: ra.wristHX ?? null, rightWristHZ: ra.wristHZ ?? null,
    leftWristUp: la.wristUp ?? null, rightWristUp: ra.wristUp ?? null,
    leftShoulderElevation: la.shoulderElevation ?? null, rightShoulderElevation: ra.shoulderElevation ?? null,
    leftKneeValgus: ll.kneeValgus ?? null, rightKneeValgus: rl.kneeValgus ?? null,
    leftHeelLift: ll.heelLift ?? null, rightHeelLift: rl.heelLift ?? null,
    leftUpperArmWorldFlexDeg: la.armWorldFlex ?? null, rightUpperArmWorldFlexDeg: ra.armWorldFlex ?? null,
    leftForearmFromDownDeg: la.forearmFromDown ?? null, rightForearmFromDownDeg: ra.forearmFromDown ?? null,
    leftForearmTiltInDeg: la.forearmTiltIn ?? null, rightForearmTiltInDeg: ra.forearmTiltIn ?? null,
  })

  // Knee separation as a fraction of ankle separation, measured along the hip line: both
  // knees caving in together narrows it, and turning slightly away from the camera shifts
  // both knees alike, so (unlike a per-knee offset) it doesn't read one knee in / one out.
  if (hipLine) {
    const lk = P(L.LEFT_KNEE), rk = P(L.RIGHT_KNEE), la = P(L.LEFT_ANKLE), ra = P(L.RIGHT_ANKLE)
    if (lk && rk && la && ra) {
      const kw = Math.abs(dot(sub(rk, lk), hipLine)), aw = Math.abs(dot(sub(ra, la), hipLine))
      out.kneeAnkleWidthRatio = aw > 0.02 ? kw / aw : null
    }
  }

  // Which way the chest faces against gravity: ~0° lying on the back (hip thrust),
  // ~90° standing, ~180° face-down (push-up, deep hinge). World y points down.
  out.chestUpDeg = Math.acos(Math.max(-1, Math.min(1, -frame.f.y))) * (180 / Math.PI)

  const lw = P(L.LEFT_WRIST), rw = P(L.RIGHT_WRIST)
  const lh = P(L.LEFT_HIP), rh = P(L.RIGHT_HIP), lk = P(L.LEFT_KNEE), rk = P(L.RIGHT_KNEE)
  if (lw && lh && lk) out.leftWristThighDist = distToSegment(lw, lh, lk) / frame.torsoLen
  if (rw && rh && rk) out.rightWristThighDist = distToSegment(rw, rh, rk) / frame.torsoLen

  // Shoulder line vs hip line, about the trunk axis.
  const hipAxis = unit(sub(rh, lh))
  if (hipAxis) {
    const hipLat = unit(sub(hipAxis, scale(frame.t, dot(hipAxis, frame.t))))
    if (hipLat) out.torsoTwistDeg = Math.acos(Math.max(-1, Math.min(1, Math.abs(dot(hipLat, frame.l))))) * DEG
  }
  return out
}
