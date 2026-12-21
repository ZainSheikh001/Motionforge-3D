import { LANDMARKS, THRESHOLDS } from './constants'
import { computeBodyKinematics } from './bodyKinematics'

const JJ_HIP_SPREAD_BASE = THRESHOLDS.JUMPING_JACKS.HIP_SPREAD_ANGLE_BASE
const jjHipApprox = (spreadDeg) =>
  typeof spreadDeg === 'number'
    ? Math.max(0, Math.min(90, JJ_HIP_SPREAD_BASE - spreadDeg))
    : null

/** Interior angle at B (degrees, 0–180), z included. null when it can't be measured — a
 *  missing landmark, a non-numeric coordinate, or a zero-length ray (two identical points) —
 *  so the frame is skipped for that angle instead of reading as 0° or NaN (QA defect D-1:
 *  a 0° knee would look like the deepest possible squat). */
export const calculateAngle3D = (A, B, C) => {
  if (!A || !B || !C) return null
  const BA = { x: A.x - B.x, y: A.y - B.y, z: (A.z || 0) - (B.z || 0) }
  const BC = { x: C.x - B.x, y: C.y - B.y, z: (C.z || 0) - (B.z || 0) }
  if (![BA.x, BA.y, BA.z, BC.x, BC.y, BC.z].every(Number.isFinite)) return null
  const dot = BA.x * BC.x + BA.y * BC.y + BA.z * BC.z
  const magBA = Math.sqrt(BA.x ** 2 + BA.y ** 2 + BA.z ** 2)
  const magBC = Math.sqrt(BC.x ** 2 + BC.y ** 2 + BC.z ** 2)
  if (magBA === 0 || magBC === 0) return null
  const cosAngle = Math.max(-1, Math.min(1, dot / (magBA * magBC)))
  return Math.acos(cosAngle) * (180 / Math.PI)
}

/** Mean of the two sides' angles; one side when the other can't be measured; null if neither. */
const meanOf2 = (a, b) => {
  const fa = Number.isFinite(a), fb = Number.isFinite(b)
  if (fa && fb) return (a + b) / 2
  return fa ? a : fb ? b : null
}

export const getMidpoint = (A, B) => {
  if (!A || !B) return null
  return {
    x: (A.x + B.x) / 2,
    y: (A.y + B.y) / 2,
    z: ((A.z || 0) + (B.z || 0)) / 2,
    visibility: Math.min(A.visibility || 0, B.visibility || 0),
  }
}

const unit3 = (x, y, z) => {
  const n = Math.sqrt(x * x + y * y + z * z)
  return n < 1e-9 ? null : { x: x / n, y: y / n, z: z / n }
}

/**
 * Trunk (hip-mid → shoulder-mid) tilt against gravity, split into total incline and the
 * sideways component relative to the body's own left-right axis (mean of hip and shoulder
 * lines, flattened to horizontal). World y points down, so "up" is −y. Ported from
 * ml-pipeline/fitness7/features.py, where it was validated on the multi-view dataset.
 */
const getTrunkTilt = (wLS, wRS, wLH, wRH, wShoulderMid, wHipMid) => {
  if (!wLS || !wRS || !wLH || !wRH || !wShoulderMid || !wHipMid) return null
  const trunk = unit3(wShoulderMid.x - wHipMid.x, wShoulderMid.y - wHipMid.y, (wShoulderMid.z ?? 0) - (wHipMid.z ?? 0))
  const hipAxis = unit3(wRH.x - wLH.x, wRH.y - wLH.y, (wRH.z ?? 0) - (wLH.z ?? 0))
  const shAxis = unit3(wRS.x - wLS.x, wRS.y - wLS.y, (wRS.z ?? 0) - (wLS.z ?? 0))
  if (!trunk || !hipAxis || !shAxis) return null
  const lat = unit3(hipAxis.x + shAxis.x, hipAxis.y + shAxis.y, hipAxis.z + shAxis.z)
  const latH = lat && unit3(lat.x, 0, lat.z)
  const upComp = -trunk.y
  const inclineDeg = Math.acos(Math.max(-1, Math.min(1, upComp))) * (180 / Math.PI)
  // asin (bounded ±90°) rather than atan2 against the up component: the two agree for an
  // upright side bend, but atan2 wraps through ±180° when the trunk is near horizontal
  // (push-up, deep row hinge), which made "change in side bend" useless there.
  const sideDeg = latH
    ? Math.asin(Math.max(-1, Math.min(1, trunk.x * latH.x + trunk.z * latH.z))) * (180 / Math.PI)
    : 0
  // Forward/back component: the horizontal direction perpendicular to latH (sign-free).
  const sagittalDeg = latH
    ? Math.asin(Math.max(-1, Math.min(1, Math.abs(trunk.x * latH.z - trunk.z * latH.x)))) * (180 / Math.PI)
    : 0
  return { inclineDeg, sideDeg, sagittalDeg }
}

/**
 * Compute all joint angles and derived metrics from MediaPipe landmarks.
 *
 * @param {Array} landmarks  - results.poseLandmarks (normalized image coords, 0–1).
 *                             Used for the `landmarks` sub-object and any threshold
 *                             comparisons that are calibrated in image space.
 * @param {Array} worldLandmarks - results.poseWorldLandmarks (metric 3-D, hip-centered).
 *                             When provided, all calculateAngle3D calls use these for
 *                             accurate z-axis depth — the key upgrade over image coords.
 *                             Falls back to `landmarks` if null/unavailable.
 */
export const calculateAllAngles = (landmarks, worldLandmarks = null) => {
  if (!landmarks || landmarks.length < 33) return {}

  // w = world landmarks when available; every angle calculation uses this set.
  // lm = image landmarks; used only for the `landmarks` sub-object and the few
  //      derived metrics whose thresholds are calibrated in normalised image units
  //      (shoulderNoseGapY, upperArmDepthDelta are re-evaluated below).
  const w   = (worldLandmarks && worldLandmarks.length >= 33) ? worldLandmarks : landmarks
  const lm  = landmarks
  const L   = LANDMARKS

  // ── image-space joints (for landmarks sub-object & image-calibrated metrics) ──
  const leftShoulder  = lm[L.LEFT_SHOULDER]
  const rightShoulder = lm[L.RIGHT_SHOULDER]
  const leftElbow     = lm[L.LEFT_ELBOW]
  const rightElbow    = lm[L.RIGHT_ELBOW]
  const leftWrist     = lm[L.LEFT_WRIST]
  const rightWrist    = lm[L.RIGHT_WRIST]
  const leftIndex     = lm[L.LEFT_INDEX]
  const rightIndex    = lm[L.RIGHT_INDEX]
  const leftHip       = lm[L.LEFT_HIP]
  const rightHip      = lm[L.RIGHT_HIP]
  const leftKnee      = lm[L.LEFT_KNEE]
  const rightKnee     = lm[L.RIGHT_KNEE]
  const leftAnkle     = lm[L.LEFT_ANKLE]
  const rightAnkle    = lm[L.RIGHT_ANKLE]
  const leftHeel      = lm[L.LEFT_HEEL]
  const rightHeel     = lm[L.RIGHT_HEEL]
  const nose          = lm[L.NOSE]

  // image-space midpoints — used for shoulderNoseGapY and the landmarks sub-object
  const shoulderMid = getMidpoint(leftShoulder, rightShoulder)
  const hipMid      = getMidpoint(leftHip, rightHip)
  const kneeMid     = getMidpoint(leftKnee, rightKnee)

  // ── world-space joints (for all calculateAngle3D calls) ──
  const wLS  = w[L.LEFT_SHOULDER]
  const wRS  = w[L.RIGHT_SHOULDER]
  const wLE  = w[L.LEFT_ELBOW]
  const wRE  = w[L.RIGHT_ELBOW]
  const wLW  = w[L.LEFT_WRIST]
  const wRW  = w[L.RIGHT_WRIST]
  const wLI  = w[L.LEFT_INDEX]
  const wRI  = w[L.RIGHT_INDEX]
  const wLH  = w[L.LEFT_HIP]
  const wRH  = w[L.RIGHT_HIP]
  const wLK  = w[L.LEFT_KNEE]
  const wRK  = w[L.RIGHT_KNEE]
  const wLA  = w[L.LEFT_ANKLE]
  const wRA  = w[L.RIGHT_ANKLE]
  const wLHeel = w[L.LEFT_HEEL]
  const wRHeel = w[L.RIGHT_HEEL]
  const wNose  = w[L.NOSE]
  const wLEar  = w[L.LEFT_EAR]
  const wREar  = w[L.RIGHT_EAR]

  // world-space midpoints — used for all angle and lean calculations
  const wShoulderMid = getMidpoint(wLS, wRS)
  const wHipMid      = getMidpoint(wLH, wRH)
  const wKneeMid     = getMidpoint(wLK, wRK)
  const trunkTilt    = getTrunkTilt(wLS, wRS, wLH, wRH, wShoulderMid, wHipMid)

  return {
    // Per-side body-frame fields for movementValidator.js (shoulder flexion/abduction,
    // elbow-to-torso distance, wrist position, shrug, knee valgus, heel lift, …).
    ...computeBodyKinematics(w),
    leftKneeAngle:   calculateAngle3D(wLH, wLK, wLA),
    rightKneeAngle:  calculateAngle3D(wRH, wRK, wRA),
    leftHipAngle:    calculateAngle3D(wLS, wLH, wLK),
    rightHipAngle:   calculateAngle3D(wRS, wRH, wRK),
    leftElbowAngle:  calculateAngle3D(wLS, wLE, wLW),
    rightElbowAngle: calculateAngle3D(wRS, wRE, wRW),
    spineAngle:      calculateAngle3D(wShoulderMid, wHipMid, wKneeMid),
    shoulderTilt:    calculateAngle3D(wLS, wShoulderMid, wRS),
    avgKneeAngle: meanOf2(calculateAngle3D(wLH, wLK, wLA), calculateAngle3D(wRH, wRK, wRA)),
    avgHipAngle: meanOf2(calculateAngle3D(wLS, wLH, wLK), calculateAngle3D(wRS, wRH, wRK)),
    avgElbowAngle: (() => {
      const lElbow = (wLS && wLE && wLW) ? calculateAngle3D(wLS, wLE, wLW) : null
      const rElbow = (wRS && wRE && wRW) ? calculateAngle3D(wRS, wRE, wRW) : null
      return meanOf2(lElbow, rElbow)
    })(),
    /** Most-flexed elbow — follows the working arm in one-arm-at-a-time curls. Read only
     *  by MISMATCH_PROBE_DEFS (wrong-exercise check during push-up / side bend / row). */
    minElbowAngle: (() => {
      const l = calculateAngle3D(wLS, wLE, wLW), r = calculateAngle3D(wRS, wRE, wRW)
      return Number.isFinite(l) && Number.isFinite(r) ? Math.min(l, r) : null
    })(),
    /** Elbow–shoulder–hip angle per side — overhead rack / abduction proxy for shoulder press. */
    leftShoulderElevationAngle:  calculateAngle3D(wLE, wLS, wLH),
    rightShoulderElevationAngle: calculateAngle3D(wRE, wRS, wRH),
    avgShoulderElevationAngle: meanOf2(calculateAngle3D(wLE, wLS, wLH), calculateAngle3D(wRE, wRS, wRH)),
    /** Hip–shoulder–elbow at shoulder (lateral raise abduction proxy). */
    leftShoulderAbductionAngle:
      wLH && wLS && wLE ? calculateAngle3D(wLH, wLS, wLE) : null,
    rightShoulderAbductionAngle:
      wRH && wRS && wRE ? calculateAngle3D(wRH, wRS, wRE) : null,
    avgShoulderAbductionAngle: (() => {
      const la = wLH && wLS && wLE ? calculateAngle3D(wLH, wLS, wLE) : null
      const ra = wRH && wRS && wRE ? calculateAngle3D(wRH, wRS, wRE) : null
      if (la == null && ra == null) return null
      if (la == null) return ra
      if (ra == null) return la
      return (la + ra) / 2
    })(),
    /** Knee–hip–ankle interior angle at hip — jumping jack spread proxy. */
    leftHipSpreadAngle:
      wLK && wLH && wLA ? calculateAngle3D(wLK, wLH, wLA) : null,
    rightHipSpreadAngle:
      wRK && wRH && wRA ? calculateAngle3D(wRK, wRH, wRA) : null,
    leftHipAbductionApprox:
      wLK && wLH && wLA ? jjHipApprox(calculateAngle3D(wLK, wLH, wLA)) : null,
    rightHipAbductionApprox:
      wRK && wRH && wRA ? jjHipApprox(calculateAngle3D(wRK, wRH, wRA)) : null,
    avgHipAbductionApprox: (() => {
      const la = wLK && wLH && wLA ? calculateAngle3D(wLK, wLH, wLA) : null
      const ra = wRK && wRH && wRA ? calculateAngle3D(wRK, wRH, wRA) : null
      if (la == null && ra == null) return null
      const l = jjHipApprox(la)
      const r = jjHipApprox(ra)
      if (l == null) return r
      if (r == null) return l
      return (l + r) / 2
    })(),
    /** Elbow–wrist–index interior angle; supinated curl ~170°+, pronation deviates lower. */
    leftWristDeviationAngle:
      wLE && wLW && wLI ? calculateAngle3D(wLE, wLW, wLI) : null,
    rightWristDeviationAngle:
      wRE && wRW && wRI ? calculateAngle3D(wRE, wRW, wRI) : null,
    /** Shoulder-to-nose vertical gap, normalized by shoulder width so it stays roughly
     *  scale-invariant regardless of how far the user stands from the camera (a fixed
     *  pixel gap gets trivially easier or harder to trip at a different distance; this
     *  ratio shouldn't). Smaller value = shoulders closer to the nose = shrug proxy.
     *  Gated on MediaPipe's own visibility score (same 0.4 cutoff used in skeleton3D.js)
     *  for all three source points — on a low-confidence frame (poor lighting, video
     *  compression, loose clothing obscuring the shoulder edge) the nose/shoulder
     *  positions themselves are unreliable, so the ratio would be garbage no matter how
     *  the threshold is tuned; skip the check that frame instead of trusting bad input. */
    shoulderNoseGapY: (() => {
      if (!nose || !shoulderMid || !leftShoulder || !rightShoulder) return null
      const MIN_VIS = 0.4
      if (
        (nose.visibility ?? 1) < MIN_VIS ||
        (leftShoulder.visibility ?? 1) < MIN_VIS ||
        (rightShoulder.visibility ?? 1) < MIN_VIS
      ) return null
      const shoulderWidthImg = Math.hypot(
        leftShoulder.x - rightShoulder.x,
        leftShoulder.y - rightShoulder.y
      )
      if (shoulderWidthImg < 0.02) return null
      return (shoulderMid.y - nose.y) / shoulderWidthImg
    })(),
    /** Upper-arm anterior swing proxy via world z (metric depth, more reliable than image z). */
    leftUpperArmDepthDelta:
      wLS && wLE ? (wLS.z ?? 0) - (wLE.z ?? 0) : 0,
    rightUpperArmDepthDelta:
      wRS && wRE ? (wRS.z ?? 0) - (wRE.z ?? 0) : 0,
    /** Lateral tilt deg of hip→shoulder vs vertical — uses world coords for metric accuracy. */
    hipShoulderLateralDeg: (() => {
      if (!wShoulderMid || !wHipMid) return 0
      const dx = wShoulderMid.x - wHipMid.x
      const dy = wHipMid.y - wShoulderMid.y
      if (dy <= 0.001) return 45
      return Math.atan2(Math.abs(dx), dy) * (180 / Math.PI)
    })(),
    /** Trunk forward/backward lean — uses world z for accurate sagittal plane detection. */
    trunkForwardLeanDeg: (() => {
      if (!wShoulderMid || !wHipMid) return 0
      const vy = wHipMid.y - wShoulderMid.y
      if (vy <= 1e-4) return 45
      const vx = wShoulderMid.x - wHipMid.x
      const vz = (wShoulderMid.z ?? 0) - (wHipMid.z ?? 0)
      const horiz = Math.sqrt(vx * vx + vz * vz)
      return Math.atan2(horiz, vy) * (180 / Math.PI)
    })(),
    /** Support-leg ankle angle — heel strike proxy. */
    leftAnkleKneeHeelAngle:
      wLK && wLA && wLHeel ? calculateAngle3D(wLK, wLA, wLHeel) : null,
    rightAnkleKneeHeelAngle:
      wRK && wRA && wRHeel ? calculateAngle3D(wRK, wRA, wRHeel) : null,
    /** World-space nose/shoulder z for head-drop detection (more reliable than image z). */
    noseZ:     wNose?.z || 0,
    shoulderZ: wShoulderMid?.z || 0,
    /** World-space shoulder–hip z-delta; negative = shoulders rolled forward toward camera (rounded shoulders). */
    shoulderHipDepthDelta:
      wShoulderMid && wHipMid
        ? (wShoulderMid.z ?? 0) - (wHipMid.z ?? 0)
        : null,
    /** Forward Head Posture angle — ear → shoulder → hip (world space).
     *  180° = perfect upright alignment; decreases as head protrudes forward. */
    fhpAngle: (() => {
      const left  = (wLEar && wLS && wLH) ? calculateAngle3D(wLEar, wLS, wLH) : null
      const right = (wREar && wRS && wRH) ? calculateAngle3D(wREar, wRS, wRH) : null
      if (left == null && right == null) return null
      if (left == null) return right
      if (right == null) return left
      return (left + right) / 2
    })(),
    /** Neck side tilt — lateral angle (°) of the ear–shoulder vector from vertical.
     *  0° = ear directly above shoulder; increases as head tilts to either side. */
    neckSideTiltDeg: (() => {
      const tilt = (ear, shoulder) => {
        if (!ear || !shoulder) return null
        const dx = Math.abs(ear.x - shoulder.x)
        const dy = Math.abs(ear.y - shoulder.y)
        if (dy < 1e-4) return 45
        return Math.atan2(dx, dy) * (180 / Math.PI)
      }
      const lt = tilt(wLEar, wLS)
      const rt = tilt(wREar, wRS)
      if (lt == null && rt == null) return null
      if (lt == null) return rt
      if (rt == null) return lt
      return (lt + rt) / 2
    })(),
    /** Shoulder level ratio — Δy / shoulder_width (world space).
     *  Normalised by shoulder width so camera distance does not inflate the value.
     *  0 = perfectly level; 0.05–0.15 = warning; > 0.15 = critical asymmetry. */
    shoulderLevelRatio: (() => {
      if (!wLS || !wRS) return null
      const dy    = Math.abs(wLS.y - wRS.y)
      const width = Math.abs(wLS.x - wRS.x)
      if (width < 1e-4) return null
      return dy / width
    })(),
    /** Trunk incline from vertical, 0° = upright, 90° = horizontal, >90° = shoulders below
     *  hips. Unlike trunkForwardLeanDeg there is no fixed-45° fallback when the shoulders
     *  drop below hip height, so it stays meaningful for prone exercises (push-up) and
     *  deep hinges (bent-over row). World y points down. */
    trunkInclineDeg: trunkTilt?.inclineDeg ?? null,
    // legs (hip-mid → ankle-mid) against gravity: ~0° standing, ~90° lying / in a plank
    legInclineDeg: (() => {
      const wAnkleMid = getMidpoint(wLA, wRA)
      if (!wHipMid || !wAnkleMid) return null
      const leg = unit3(wAnkleMid.x - wHipMid.x, wAnkleMid.y - wHipMid.y, (wAnkleMid.z ?? 0) - (wHipMid.z ?? 0))
      return leg ? Math.acos(Math.max(-1, Math.min(1, leg.y))) * (180 / Math.PI) : null
    })(),
    /** Sideways trunk bend against gravity (unsigned / signed: + = toward body's right).
     *  Measured against gravity, not the pelvis — MediaPipe's hip points tilt along with
     *  the torso during a side bend, so a pelvis-relative angle cancels out. */
    trunkSideBendDeg: trunkTilt ? Math.abs(trunkTilt.sideDeg) : null,
    trunkSideBendSignedDeg: trunkTilt?.sideDeg ?? null,
    /** Forward (or backward) trunk lean only, unsigned — excludes any sideways bend. */
    trunkSagittalDeg: trunkTilt?.sagittalDeg ?? null,
    /** How squarely the shoulders face the camera: |Δx| / horizontal length of the
     *  world-space shoulder line. ~1 facing the camera, ~0.7 at 45°, ~0.1 side-on. */
    shoulderFacingRatio: (() => {
      if (!wLS || !wRS) return null
      const dx = wRS.x - wLS.x, dz = (wRS.z ?? 0) - (wLS.z ?? 0)
      const h = Math.hypot(dx, dz)
      return h < 1e-6 ? null : Math.abs(dx) / h
    })(),
    /** Signed hip offset from the shoulder→ankle line as a fraction of that line's length:
     *  + = hips below the line (sag), − = hips above it (pike). Push-up body-line check. */
    bodyLineHipOffset: (() => {
      const wAnkleMid = getMidpoint(wLA, wRA)
      if (!wShoulderMid || !wHipMid || !wAnkleMid) return null
      const lx = wAnkleMid.x - wShoulderMid.x, ly = wAnkleMid.y - wShoulderMid.y, lz = wAnkleMid.z - wShoulderMid.z
      const len2 = lx * lx + ly * ly + lz * lz
      if (len2 < 1e-9) return null
      const t = ((wHipMid.x - wShoulderMid.x) * lx + (wHipMid.y - wShoulderMid.y) * ly + (wHipMid.z - wShoulderMid.z) * lz) / len2
      const ox = wHipMid.x - (wShoulderMid.x + t * lx)
      const oy = wHipMid.y - (wShoulderMid.y + t * ly)
      const oz = wHipMid.z - (wShoulderMid.z + t * lz)
      return Math.sign(oy) * Math.sqrt(ox * ox + oy * oy + oz * oz) / Math.sqrt(len2)
    })(),
    /** Image-space landmarks for all positional comparisons in error detection.
     *  Thresholds in errorDetection3D.js are calibrated in normalised image units. */
    landmarks: {
      leftKnee, rightKnee,
      leftAnkle, rightAnkle,
      leftHeel, rightHeel,
      leftHip, rightHip,
      leftShoulder, rightShoulder,
      leftElbow, rightElbow,
      leftWrist, rightWrist,
      leftIndex, rightIndex,
      shoulderMid, hipMid, kneeMid,
      nose,
    },
  }
}
