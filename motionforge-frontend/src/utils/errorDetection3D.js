import { THRESHOLDS, ERRORS, ERROR_MESSAGES } from './constants'

const HIGH_SEVERITY = new Set([
  ERRORS.BACK_ROUNDING,
  ERRORS.KNEE_VALGUS_LEFT,
  ERRORS.KNEE_VALGUS_RIGHT,
  ERRORS.HIP_SAG,
  ERRORS.HYPEREXTENSION,
  ERRORS.SHOULDER_PRESS_IMPINGEMENT,
  ERRORS.SHOULDER_PRESS_LUMBAR,
  ERRORS.BICEP_CURL_ELBOW_SWING,
  ERRORS.BICEP_CURL_BACK_LEAN,
  ERRORS.HAMMER_CURL_GRIP_ROTATION,
  ERRORS.HAMMER_CURL_BACK_LEAN,
  ERRORS.LATERAL_RAISE_OVER_RAISE,
  ERRORS.JUMPING_JACK_ARM_LEG_DESYNC,
  ERRORS.JUMPING_JACK_STIFF_KNEE,
  ERRORS.HIGH_KNEES_LOW_DRIVE,
  ERRORS.HIGH_KNEES_STIFF_STANCE,
  ERRORS.POSTURE_FHP_CRITICAL,
  ERRORS.POSTURE_SPINE_CRITICAL,
  ERRORS.POSTURE_SHOULDER_TILT_CRITICAL,
  ERRORS.POSTURE_NECK_TILT_CRITICAL,
  ERRORS.POSTURE_ROUNDED_SHOULDERS,
])

const getSeverity = (key) => HIGH_SEVERITY.has(key) ? 'high' : 'medium'

const flag = (errors, condition, key) => {
  if (condition) errors.push({ key, message: ERROR_MESSAGES[key], severity: getSeverity(key) })
}

/**
 * @param exerciseThresholds Optional scaled thresholds from getExerciseThresholds(...) for this exerciseType.
 * @param meta Extra frame context — e.g. `lateralNeutralShoulderY` smoothed baseline for trap detection.
 */
export const detectErrors = (angles, exerciseType, exerciseThresholds = null, meta = {}) => {
  if (!angles || !exerciseType) return []
  const errors = []
  const lm = angles.landmarks
  if (!lm) return errors

  switch (exerciseType) {
    case 'squat': {
      const T = exerciseThresholds ?? THRESHOLDS.SQUAT
      const knee = angles.avgKneeAngle
      const inSquatMotion =
        typeof knee === 'number' &&
        !Number.isNaN(knee) &&
        knee <= T.DESCENDING_ANGLE &&
        knee >= T.BOTTOM_ANGLE - 48

      if (lm.leftKnee && lm.leftAnkle)
        flag(errors, inSquatMotion && lm.leftKnee.x < lm.leftAnkle.x - T.KNEE_VALGUS, ERRORS.KNEE_VALGUS_LEFT)
      if (lm.rightKnee && lm.rightAnkle)
        flag(errors, inSquatMotion && lm.rightKnee.x > lm.rightAnkle.x + T.KNEE_VALGUS, ERRORS.KNEE_VALGUS_RIGHT)

      flag(errors, inSquatMotion && angles.spineAngle > 0 && angles.spineAngle < T.BACK_ROUNDING, ERRORS.BACK_ROUNDING)

      flag(
        errors,
        inSquatMotion &&
          typeof angles.trunkForwardLeanDeg === 'number' &&
          angles.trunkForwardLeanDeg > T.TRUNK_FORWARD_MAX_DEG,
        ERRORS.FORWARD_LEAN,
      )

      flag(
        errors,
        inSquatMotion &&
          typeof angles.hipShoulderLateralDeg === 'number' &&
          angles.hipShoulderLateralDeg > T.LATERAL_SWAY_MAX_DEG,
        ERRORS.SQUAT_LATERAL_SWAY,
      )

      const lk = angles.leftKneeAngle
      const rk = angles.rightKneeAngle
      flag(
        errors,
        inSquatMotion &&
          typeof lk === 'number' &&
          typeof rk === 'number' &&
          Math.abs(lk - rk) > T.KNEE_ASYMMETRY_MAX_DEG,
        ERRORS.SQUAT_KNEE_ASYMMETRY,
      )

      flag(
        errors,
        inSquatMotion &&
          angles.spineAngle > 0 &&
          angles.spineAngle < T.BACK_ROUNDING + T.SPINE_SOFT_MARGIN &&
          angles.spineAngle >= T.BACK_ROUNDING,
        ERRORS.SQUAT_SPINE_SOFT,
      )
      break
    }

    case 'pushup': {
      // Data-derived (ml-pipeline/fitness7): the previous CLAUDE.md-based checks here
      // (elbow x-offset > 0.08, spine < 170°, nose z > 0.2) flagged 92% of GOOD-form reps
      // on real footage. Each check below trips on only ~2–3% of good reps.
      const T = THRESHOLDS.PUSHUP_FORM
      const incline = angles.trunkInclineDeg
      const prone = typeof incline === 'number' && incline >= T.PRONE_MIN_INCLINE && incline <= T.PRONE_MAX_INCLINE
      if (!prone) break
      const bottom = angles.avgElbowAngle > 0 && angles.avgElbowAngle < T.BOTTOM_ZONE_ELBOW
      flag(errors, angles.bodyLineHipOffset != null && angles.bodyLineHipOffset < T.HIP_PIKE_OFFSET, ERRORS.PUSHUP_HIP_PIKE)
      flag(errors, bottom && angles.avgKneeAngle > 0 && angles.avgKneeAngle < T.KNEES_BENT_MAX, ERRORS.PUSHUP_KNEES_BENT)
      flag(errors, bottom && angles.avgShoulderAbductionAngle > T.ELBOW_FLARE_ABDUCTION, ERRORS.ELBOW_FLARE)
      break
    }

    case 'dumbbell_side_bend': {
      const T = THRESHOLDS.DUMBBELL_SIDE_BEND
      if (!(angles.avgKneeAngle > T.STANDING_KNEE_MIN)) break
      flag(errors, angles.trunkInclineDeg > T.FORWARD_LEAN_INCLINE, ERRORS.SIDE_BEND_FORWARD_LEAN)
      flag(errors, angles.avgShoulderAbductionAngle > T.ARM_DRIFT_ABDUCTION, ERRORS.SIDE_BEND_ARM_DRIFT)
      flag(errors, angles.hipShoulderLateralDeg > T.OVER_BEND_LATERAL, ERRORS.SIDE_BEND_OVER_BEND)
      break
    }

    case 'dumbbell_bent_over_row': {
      const T = THRESHOLDS.DUMBBELL_BENT_OVER_ROW
      const incline = angles.trunkInclineDeg
      if (typeof incline !== 'number') break
      const pulling = angles.avgElbowAngle > 0 && angles.avgElbowAngle < T.PULL_ZONE_ELBOW
      flag(errors, pulling && incline < T.TOO_UPRIGHT_INCLINE, ERRORS.ROW_TOO_UPRIGHT)
      flag(errors, incline > T.TOO_LOW_INCLINE, ERRORS.ROW_TORSO_TOO_LOW)
      const start = meta.repStartTrunkInclineDeg
      flag(errors, pulling && typeof start === 'number' && start - incline > T.SWING_RISE_DEG, ERRORS.ROW_TORSO_SWING)
      break
    }

    case 'lunge': {
      const T = exerciseThresholds ?? THRESHOLDS.LUNGE
      const leftK  = typeof angles.leftKneeAngle  === 'number' ? angles.leftKneeAngle  : 180
      const rightK = typeof angles.rightKneeAngle === 'number' ? angles.rightKneeAngle : 180
      const frontKnee = Math.min(leftK, rightK)
      const inLungeMotion = frontKnee <= T.STEPPING_ANGLE && frontKnee >= T.BOTTOM_ANGLE - 40

      // Knee valgus: check both legs — front leg is whichever has the lower angle
      if (lm.leftKnee && lm.leftAnkle)
        flag(errors, inLungeMotion && lm.leftKnee.x < lm.leftAnkle.x - T.KNEE_PAST_TOE, ERRORS.KNEE_VALGUS_LEFT)
      if (lm.rightKnee && lm.rightAnkle)
        flag(errors, inLungeMotion && lm.rightKnee.x > lm.rightAnkle.x + T.KNEE_PAST_TOE, ERRORS.KNEE_VALGUS_RIGHT)
      flag(errors, inLungeMotion && angles.spineAngle > 0 && angles.spineAngle < T.SPINE_UPRIGHT, ERRORS.BACK_ROUNDING)
      if (lm.leftHip && lm.rightHip)
        flag(errors, inLungeMotion && Math.abs(lm.leftHip.y - lm.rightHip.y) > T.UNEVEN_HIP, ERRORS.SHOULDER_TILT)
      break
    }

    case 'deadlift': {
      const T = exerciseThresholds ?? THRESHOLDS.DEADLIFT
      const hip = angles.avgHipAngle
      // Guard: only check form errors while actively hinging — not when standing still
      const inDeadliftMotion =
        typeof hip === 'number' &&
        !Number.isNaN(hip) &&
        hip <= T.HINGING_ANGLE &&
        hip >= T.BOTTOM_ANGLE - 50

      flag(errors, inDeadliftMotion && angles.spineAngle > 0 && angles.spineAngle < T.BACK_ROUNDING, ERRORS.BACK_ROUNDING)
      if (lm.leftKnee && lm.leftAnkle)
        flag(errors, inDeadliftMotion && lm.leftKnee.x < lm.leftAnkle.x - T.KNEE_CAVE, ERRORS.KNEE_VALGUS_LEFT)
      if (lm.rightKnee && lm.rightAnkle)
        flag(errors, inDeadliftMotion && lm.rightKnee.x > lm.rightAnkle.x + T.KNEE_CAVE, ERRORS.KNEE_VALGUS_RIGHT)
      break
    }

    case 'dumbbell_shoulder_press': {
      const T = exerciseThresholds ?? THRESHOLDS.DUMBBELL_SHOULDER_PRESS
      const elbow = angles.avgElbowAngle
      const pressing = elbow > T.PRESS_THRESHOLD

      const impL =
        lm.leftShoulder &&
        lm.leftElbow &&
        (lm.leftShoulder.z ?? 0) - (lm.leftElbow.z ?? 0) > T.IMPINGEMENT_DEPTH_DELTA
      const impR =
        lm.rightShoulder &&
        lm.rightElbow &&
        (lm.rightShoulder.z ?? 0) - (lm.rightElbow.z ?? 0) > T.IMPINGEMENT_DEPTH_DELTA
      flag(errors, pressing && Boolean(impL || impR), ERRORS.SHOULDER_PRESS_IMPINGEMENT)

      const flareL =
        lm.leftElbow &&
        lm.leftShoulder &&
        Math.abs(lm.leftElbow.x - lm.leftShoulder.x) > T.ELBOW_FLARE_X
      const flareR =
        lm.rightElbow &&
        lm.rightShoulder &&
        Math.abs(lm.rightElbow.x - lm.rightShoulder.x) > T.ELBOW_FLARE_X
      flag(errors, pressing && Boolean(flareL || flareR), ERRORS.SHOULDER_PRESS_ELBOW_FLARE)

      flag(
        errors,
        pressing &&
          typeof angles.trunkForwardLeanDeg === 'number' &&
          angles.trunkForwardLeanDeg > T.LUMBAR_ARCH_MAX_DEG,
        ERRORS.SHOULDER_PRESS_LUMBAR
      )

      const nearLockout = elbow >= T.LOCKOUT_ANGLE - 8
      flag(
        errors,
        nearLockout &&
          lm.leftWrist &&
          lm.rightWrist &&
          Math.abs(lm.leftWrist.y - lm.rightWrist.y) > T.UNEVEN_WRIST_Y,
        ERRORS.SHOULDER_PRESS_UNEVEN
      )

      const midOk = lm.shoulderMid && lm.hipMid
      flag(
        errors,
        pressing &&
          Boolean(midOk) &&
          Math.abs(lm.shoulderMid.x - lm.hipMid.x) > T.CORE_STACK_OFFSET_MAX,
        ERRORS.SHOULDER_PRESS_CORE_SWAY
      )
      break
    }

    case 'dumbbell_bicep_curl': {
      const T = exerciseThresholds ?? THRESHOLDS.DUMBBELL_BICEP_CURL
      const curling = angles.avgElbowAngle < T.CURL_PHASE_ANGLE
      const atPeak = angles.avgElbowAngle < T.PEAK_LEAN_ZONE

      const swingL =
        Math.abs(angles.leftUpperArmDepthDelta ?? 0) > T.ELBOW_SWING_DEPTH
      const swingR =
        Math.abs(angles.rightUpperArmDepthDelta ?? 0) > T.ELBOW_SWING_DEPTH
      flag(errors, curling && (swingL || swingR), ERRORS.BICEP_CURL_ELBOW_SWING)

      flag(
        errors,
        curling &&
          angles.shoulderNoseGapY != null &&
          angles.shoulderNoseGapY < T.SHOULDER_RAISE_NOSE_GAP,
        ERRORS.BICEP_CURL_SHOULDER_RAISE
      )

      flag(
        errors,
        atPeak && angles.hipShoulderLateralDeg > T.BACK_LEAN_PEAK_DEG,
        ERRORS.BICEP_CURL_BACK_LEAN
      )

      const wristAngles = [
        angles.leftWristDeviationAngle,
        angles.rightWristDeviationAngle,
      ].filter((v) => typeof v === 'number' && !Number.isNaN(v))
      if (wristAngles.length > 0 && curling) {
        const avgW = wristAngles.reduce((a, b) => a + b, 0) / wristAngles.length
        const minSupinated = Math.min(
          T.WRIST_SUPINATION_MIN_DEG,
          180 - T.WRIST_DEVIATION_DEG
        )
        flag(errors, avgW < minSupinated, ERRORS.BICEP_CURL_WRIST_DEVIATION)
      }

      flag(
        errors,
        curling &&
          Math.abs((angles.leftElbowAngle ?? 0) - (angles.rightElbowAngle ?? 0)) >
            T.ASYMMETRY_DEG,
        ERRORS.BICEP_CURL_ASYMMETRY
      )
      break
    }

    case 'dumbbell_hammer_curl': {
      const T = exerciseThresholds ?? THRESHOLDS.DUMBBELL_HAMMER_CURL
      const curling = angles.avgElbowAngle < T.CURL_PHASE_ANGLE
      const atPeakLean = angles.avgElbowAngle < T.PEAK_LEAN_ZONE
      const nearPeakShr =
        angles.avgElbowAngle < T.PEAK_SHRUG_ZONE

      const swingL =
        Math.abs(angles.leftUpperArmDepthDelta ?? 0) > T.ELBOW_SWING_DEPTH
      const swingR =
        Math.abs(angles.rightUpperArmDepthDelta ?? 0) > T.ELBOW_SWING_DEPTH
      flag(errors, curling && (swingL || swingR), ERRORS.HAMMER_CURL_ELBOW_SWING)

      flag(
        errors,
        nearPeakShr &&
          angles.shoulderNoseGapY != null &&
          angles.shoulderNoseGapY < T.SHOULDER_SHRUG_GAP,
        ERRORS.HAMMER_CURL_SHOULDER_SHRUG
      )

      flag(
        errors,
        atPeakLean && angles.hipShoulderLateralDeg > T.BACK_LEAN_PEAK_DEG,
        ERRORS.HAMMER_CURL_BACK_LEAN
      )

      const wristAngles = [
        angles.leftWristDeviationAngle,
        angles.rightWristDeviationAngle,
      ].filter((v) => typeof v === 'number' && !Number.isNaN(v))
      const gripCheck = angles.avgElbowAngle <= T.GRIP_CHECK_ELBOW_MAX
      if (wristAngles.length > 0 && gripCheck) {
        const tgt = T.NEUTRAL_WRIST_ANGLE_TARGET
        const maxD = T.GRIP_ROTATION_MAX_DEG
        const avgW =
          wristAngles.reduce((a, b) => a + b, 0) / wristAngles.length
        flag(errors, Math.abs(avgW - tgt) > maxD, ERRORS.HAMMER_CURL_GRIP_ROTATION)
      }

      flag(
        errors,
        curling &&
          Math.abs((angles.leftElbowAngle ?? 0) - (angles.rightElbowAngle ?? 0)) >
            T.ASYMMETRY_DEG,
        ERRORS.HAMMER_CURL_ASYMMETRY
      )
      break
    }

    case 'dumbbell_lateral_raise': {
      const T = exerciseThresholds ?? THRESHOLDS.DUMBBELL_LATERAL_RAISE
      const abd = angles.avgShoulderAbductionAngle
      if (abd == null || Number.isNaN(abd)) break

      const raising = abd > T.RAISE_DETECT_MIN
      const peakForm = abd >= T.PEAK_FORM_ZONE

      const shoulderMid = lm.shoulderMid
      const baseY = meta.lateralNeutralShoulderY
      flag(
        errors,
        raising &&
          typeof baseY === 'number' &&
          shoulderMid &&
          shoulderMid.y < baseY - T.TRAP_SHRUG_DROP_Y,
        ERRORS.LATERAL_RAISE_TRAP_SHRUG,
      )

      flag(
        errors,
        raising && angles.hipShoulderLateralDeg > T.TRUNK_SIDE_LEAN_DEG,
        ERRORS.LATERAL_RAISE_TRUNK_LEAN,
      )

      flag(
        errors,
        raising &&
          typeof angles.avgElbowAngle === 'number' &&
          angles.avgElbowAngle < T.ELBOW_STRAIGHT_MIN_DEG,
        ERRORS.LATERAL_RAISE_ELBOW_BEND,
      )

      const lw = lm.leftWrist
      const le = lm.leftElbow
      const rw = lm.rightWrist
      const re = lm.rightElbow
      const eps = T.WRIST_DROP_EPS
      const wristDropped =
        peakForm &&
        ((lw && le && lw.y > le.y + eps) || (rw && re && rw.y > re.y + eps))
      flag(errors, Boolean(wristDropped), ERRORS.LATERAL_RAISE_WRIST_DROP)

      flag(errors, abd > T.IMPINGEMENT_ABDUCTION, ERRORS.LATERAL_RAISE_OVER_RAISE)
      break
    }

    case 'jumping_jacks': {
      const T = exerciseThresholds ?? THRESHOLDS.JUMPING_JACKS
      const jj = meta.jumpJack || {}

      flag(
        errors,
        Boolean(jj.armLegSyncViolation),
        ERRORS.JUMPING_JACK_ARM_LEG_DESYNC,
      )
      flag(
        errors,
        Boolean(jj.stiffKneeLanding),
        ERRORS.JUMPING_JACK_STIFF_KNEE,
      )

      flag(
        errors,
        jj.inJump &&
          typeof angles.hipShoulderLateralDeg === 'number' &&
          angles.hipShoulderLateralDeg > T.TRUNK_SIDE_LEAN_DEG,
        ERRORS.JUMPING_JACK_TRUNK_LEAN,
      )

      const la = angles.leftShoulderAbductionAngle
      const ra = angles.rightShoulderAbductionAngle
      flag(
        errors,
        Boolean(jj.atOpenWide) &&
          typeof la === 'number' &&
          typeof ra === 'number' &&
          Math.abs(la - ra) > T.OPEN_ASYMMETRY_ARM_DEG,
        ERRORS.JUMPING_JACK_ASYMMETRY_ARMS,
      )

      const hl = angles.leftHipAbductionApprox
      const hr = angles.rightHipAbductionApprox
      flag(
        errors,
        Boolean(jj.atOpenWide) &&
          typeof hl === 'number' &&
          typeof hr === 'number' &&
          Math.abs(hl - hr) > T.OPEN_ASYMMETRY_LEG_DEG,
        ERRORS.JUMPING_JACK_ASYMMETRY_LEGS,
      )
      break
    }

    case 'high_knees': {
      const T = exerciseThresholds ?? THRESHOLDS.HIGH_KNEES
      const hk = meta.highKnee || {}

      flag(errors, Boolean(hk.lowDrivePulse), ERRORS.HIGH_KNEES_LOW_DRIVE)
      flag(
        errors,
        Boolean(hk.cadencePulse),
        ERRORS.HIGH_KNEES_CADENCE_SLOW,
      )
      flag(errors, Boolean(hk.noArmPulse), ERRORS.HIGH_KNEES_NO_ARM_DRIVE)
      flag(errors, Boolean(hk.heelPulse), ERRORS.HIGH_KNEES_HEEL_LANDING)

      flag(
        errors,
        hk.inCycle &&
          typeof angles.trunkForwardLeanDeg === 'number' &&
          angles.trunkForwardLeanDeg > T.TRUNK_FORWARD_LEAN_MAX_DEG,
        ERRORS.HIGH_KNEES_TRUNK_FORWARD,
      )

      flag(
        errors,
        (hk.inCycle && hk.supportStiff) || Boolean(hk.stiffPulse),
        ERRORS.HIGH_KNEES_STIFF_STANCE,
      )

      flag(
        errors,
        (hk.inCycle && hk.lateralBad) || Boolean(hk.lateralPulse),
        ERRORS.HIGH_KNEES_LATERAL_SWAY,
      )
      break
    }

    case 'posture_analysis': {
      // Sitting desk posture — all checks use upper-body landmarks only.
      // Each metric has WARNING and CRITICAL tiers; only one fires per check (mutually exclusive).
      const T = exerciseThresholds ?? THRESHOLDS.POSTURE_ANALYSIS

      // 1. Forward Head Posture — ear → shoulder → hip angle (biomechanically correct per spec).
      //    180° = ear above shoulder above hip (perfect); decreases as head protrudes forward.
      if (typeof angles.fhpAngle === 'number' && angles.fhpAngle > 0) {
        if (angles.fhpAngle < T.FHP_CRITICAL) {
          flag(errors, true, ERRORS.POSTURE_FHP_CRITICAL)
        } else if (angles.fhpAngle < T.FHP_WARNING) {
          flag(errors, true, ERRORS.POSTURE_FHP_WARNING)
        }
      }

      // 2. Spine / torso forward lean — trunkForwardLeanDeg (degrees from vertical).
      //    Spec: Warning 10–20°, Critical > 20°.
      if (typeof angles.trunkForwardLeanDeg === 'number') {
        if (angles.trunkForwardLeanDeg > T.SPINE_CRITICAL_DEG) {
          flag(errors, true, ERRORS.POSTURE_SPINE_CRITICAL)
        } else if (angles.trunkForwardLeanDeg > T.SPINE_WARNING_DEG) {
          flag(errors, true, ERRORS.POSTURE_SPINE_WARNING)
        }
      }

      // 3. Shoulder level — normalised ratio Δy / shoulder_width (body-size independent).
      //    Spec: Warning 0.05–0.15, Critical > 0.15.
      if (typeof angles.shoulderLevelRatio === 'number') {
        if (angles.shoulderLevelRatio > T.SHOULDER_LEVEL_CRITICAL) {
          flag(errors, true, ERRORS.POSTURE_SHOULDER_TILT_CRITICAL)
        } else if (angles.shoulderLevelRatio > T.SHOULDER_LEVEL_WARNING) {
          flag(errors, true, ERRORS.POSTURE_SHOULDER_TILT_WARNING)
        }
      }

      // 4. Neck side tilt — lateral deviation of ear–shoulder vector from vertical.
      //    Spec: Warning 5–15°, Critical > 15°.
      if (typeof angles.neckSideTiltDeg === 'number') {
        if (angles.neckSideTiltDeg > T.NECK_TILT_CRITICAL_DEG) {
          flag(errors, true, ERRORS.POSTURE_NECK_TILT_CRITICAL)
        } else if (angles.neckSideTiltDeg > T.NECK_TILT_WARNING_DEG) {
          flag(errors, true, ERRORS.POSTURE_NECK_TILT_WARNING)
        }
      }

      // 5. Rounded / hunched shoulders — world-space z-delta (shoulders closer to camera than hips).
      flag(
        errors,
        angles.shoulderHipDepthDelta != null &&
          angles.shoulderHipDepthDelta < -T.ROUNDED_SHOULDERS_Z,
        ERRORS.POSTURE_ROUNDED_SHOULDERS,
      )

      // 6. Full-body lateral lean — one side of chair.
      flag(
        errors,
        typeof angles.hipShoulderLateralDeg === 'number' &&
          angles.hipShoulderLateralDeg > T.LATERAL_TILT_DEG,
        ERRORS.POSTURE_LATERAL_TILT,
      )

      break
    }
  }

  return errors
}

const CHECKS_BY_EXERCISE = {
  squat: [
    'Knee tracking',
    'Back position',
    'Hip alignment',
    'Chest position',
    'Symmetry',
    'Depth',
  ],
  pushup:   ['Hip position', 'Legs straight', 'Elbows tucked'],
  dumbbell_side_bend: ['Sideways bend', 'Dumbbell close to leg', 'Control of range'],
  dumbbell_bent_over_row: ['Hinged torso', 'Torso steady', 'Back angle'],
  lunge:    ['Knee position', 'Hip alignment', 'Torso position'],
  deadlift: ['Back position', 'Hip hinge', 'Knee tracking'],
  dumbbell_shoulder_press: ['Shoulder path', 'Elbow position', 'Core stack'],
  dumbbell_bicep_curl: ['Upper-arm stability', 'Shoulder relaxation', 'Wrist neutrality'],
  dumbbell_hammer_curl: ['Neutral grip', 'Upper-arm stability', 'Shoulders relaxed'],
  dumbbell_lateral_raise: ['Trap relaxation', 'Trunk position', 'Elbow line'],
  jumping_jacks: ['Arm-leg timing', 'Landing softness', 'Trunk symmetry'],
  high_knees: ['Knee height', 'Trunk posture', 'Arm rhythm'],
  posture_analysis: ['Head position', 'Neck tilt', 'Spine alignment', 'Shoulder level', 'Shoulder roll', 'Lateral tilt'],
}

export const getCorrectItems = (errors, exerciseType) => {
  const errorMessages = errors.map((e) => e.message.toLowerCase())
  const checks = CHECKS_BY_EXERCISE[exerciseType] || []
  return checks.filter(
    (check) => !errorMessages.some((msg) => msg.includes(check.split(' ')[0].toLowerCase()))
  )
}
