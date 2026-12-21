import { SCORING, THRESHOLDS, ERRORS } from './constants'

const SHOULDER_PRESS_DEDUCTIONS = {
  shoulder_press_impingement: 10,
  shoulder_press_elbow_flare: 10,
  shoulder_press_lumbar: 15,
  shoulder_press_core_sway: 10,
  shoulder_press_uneven: 10,
}

const BICEP_CURL_DEDUCTIONS = {
  bicep_curl_elbow_swing: 10,
  bicep_curl_shoulder_raise: 10,
  bicep_curl_back_lean: 15,
  bicep_curl_wrist_deviation: 10,
  bicep_curl_asymmetry: 10,
}

const HAMMER_CURL_DEDUCTIONS = {
  hammer_curl_grip_rotation: 15,
  hammer_curl_elbow_swing: 10,
  hammer_curl_shoulder_shrug: 10,
  hammer_curl_back_lean: 10,
  hammer_curl_asymmetry: 10,
}

const LATERAL_RAISE_DEDUCTIONS = {
  lateral_raise_trap_shrug: 10,
  lateral_raise_trunk_lean: 10,
  lateral_raise_elbow_bend: 10,
  lateral_raise_wrist_drop: 10,
  lateral_raise_over_raise: 10,
}

const JUMPING_JACK_DEDUCTIONS = {
  jumping_jack_arm_leg_desync: 15,
  jumping_jack_stiff_knee: 15,
  jumping_jack_trunk_lean: 10,
  jumping_jack_asymmetry_arms: 5,
  jumping_jack_asymmetry_legs: 5,
}

const HIGH_KNEES_DEDUCTIONS = {
  high_knees_low_drive: 20,
  high_knees_trunk_forward: 15,
  high_knees_no_arm_drive: 10,
  high_knees_stiff_stance: 10,
  high_knees_lateral_sway: 10,
  high_knees_cadence_slow: 10,
  high_knees_heel_landing: 10,
}

/** Squat-specific deductions — avoids generic flat −10 on everything + enables nuanced scoring. */
const SQUAT_DEDUCTIONS = {
  knee_valgus_left: 12,
  knee_valgus_right: 12,
  back_rounding: 18,
  shallow_rep: 15,
  forward_lean: 12,
  squat_lateral_sway: 10,
  squat_knee_asymmetry: 10,
  squat_spine_soft: 8,
}

export const calculateRepScore = (
  errors,
  angles,
  exerciseType,
  minAngleThisRep,
  exerciseThresholds = null,
  repMetrics = {}
) => {
  let score = SCORING.BASE_SCORE

  if (exerciseType === 'dumbbell_shoulder_press') {
    errors.forEach((error) => {
      score -= SHOULDER_PRESS_DEDUCTIONS[error.key] ?? SCORING.ERROR_DEDUCTION
      if (error.severity === 'high') score -= 5
      if (
        error.key === ERRORS.SHOULDER_PRESS_LUMBAR &&
        angles?.spineAngle != null &&
        exerciseThresholds?.LUMBAR_ARCH_SPINE_MIN != null
      ) {
        const over = angles.spineAngle - exerciseThresholds.LUMBAR_ARCH_SPINE_MIN
        if (over > 0) score -= Math.min(10, over * 1.2)
      }
    })
    const qMin = exerciseThresholds?.LOCKOUT_QUALITY_MIN ?? 155
    const peak = repMetrics.peakExtensionAngle
    if (typeof peak === 'number' && peak < qMin) score -= 15
    return Math.max(0, Math.round(score))
  }

  if (exerciseType === 'dumbbell_bicep_curl') {
    errors.forEach((error) => {
      const d = BICEP_CURL_DEDUCTIONS[error.key]
      score -= typeof d === 'number' ? d : SCORING.ERROR_DEDUCTION
      if (error.severity === 'high') score -= 5
      if (
        error.key === ERRORS.BICEP_CURL_BACK_LEAN &&
        exerciseThresholds?.BACK_LEAN_PEAK_DEG != null &&
        angles?.hipShoulderLateralDeg != null
      ) {
        const over =
          angles.hipShoulderLateralDeg - exerciseThresholds.BACK_LEAN_PEAK_DEG
        if (over > 0) score -= Math.min(5, Math.round(over * 1.2))
      }
    })
    const shallowTh =
      exerciseThresholds?.INCOMPLETE_ANGLE ?? THRESHOLDS.DUMBBELL_BICEP_CURL.INCOMPLETE_ANGLE
    if (typeof minAngleThisRep === 'number' && minAngleThisRep > shallowTh) {
      score -= SCORING.SHALLOW_DEDUCTION
    }
    return Math.max(0, Math.round(score))
  }

  if (exerciseType === 'dumbbell_hammer_curl') {
    errors.forEach((error) => {
      const d = HAMMER_CURL_DEDUCTIONS[error.key]
      score -= typeof d === 'number' ? d : SCORING.ERROR_DEDUCTION
      if (error.severity === 'high') score -= 5
      if (
        error.key === ERRORS.HAMMER_CURL_BACK_LEAN &&
        exerciseThresholds?.BACK_LEAN_PEAK_DEG != null &&
        angles?.hipShoulderLateralDeg != null
      ) {
        const over =
          angles.hipShoulderLateralDeg - exerciseThresholds.BACK_LEAN_PEAK_DEG
        if (over > 0) score -= Math.min(10, Math.round(over * 0.95))
      }
    })
    const shallowTh =
      exerciseThresholds?.INCOMPLETE_ANGLE ?? THRESHOLDS.DUMBBELL_HAMMER_CURL.INCOMPLETE_ANGLE
    if (typeof minAngleThisRep === 'number' && minAngleThisRep > shallowTh) {
      score -= SCORING.SHALLOW_DEDUCTION
    }
    return Math.max(0, Math.round(score))
  }

  if (exerciseType === 'dumbbell_lateral_raise') {
    errors.forEach((error) => {
      const d = LATERAL_RAISE_DEDUCTIONS[error.key]
      score -= typeof d === 'number' ? d : SCORING.ERROR_DEDUCTION
      if (error.severity === 'high') score -= 5
      if (
        error.key === ERRORS.LATERAL_RAISE_TRUNK_LEAN &&
        exerciseThresholds?.TRUNK_SIDE_LEAN_DEG != null &&
        angles?.hipShoulderLateralDeg != null
      ) {
        const over =
          angles.hipShoulderLateralDeg - exerciseThresholds.TRUNK_SIDE_LEAN_DEG
        if (over > 0) score -= Math.min(10, Math.round(over * 1.1))
      }
    })
    const peakMin =
      exerciseThresholds?.PEAK_MIN ?? THRESHOLDS.DUMBBELL_LATERAL_RAISE.PEAK_MIN
    const p = repMetrics.peakAbductionAngle
    if (typeof p === 'number' && p < peakMin) {
      score -= SCORING.SHALLOW_DEDUCTION
    }
    return Math.max(0, Math.round(score))
  }

  if (exerciseType === 'jumping_jacks') {
    errors.forEach((error) => {
      const d = JUMPING_JACK_DEDUCTIONS[error.key]
      score -= typeof d === 'number' ? d : SCORING.ERROR_DEDUCTION
      if (error.severity === 'high') score -= 5
      if (
        error.key === ERRORS.JUMPING_JACK_TRUNK_LEAN &&
        exerciseThresholds?.TRUNK_SIDE_LEAN_DEG != null &&
        angles?.hipShoulderLateralDeg != null
      ) {
        const over =
          angles.hipShoulderLateralDeg -
          exerciseThresholds.TRUNK_SIDE_LEAN_DEG
        if (over > 0) score -= Math.min(10, Math.round(over))
      }
    })
    const T = exerciseThresholds ?? THRESHOLDS.JUMPING_JACKS
    const jj = repMetrics.jumpJackRep || {}
    if (
      typeof jj.peakShoulderAbduction === 'number' &&
      jj.peakShoulderAbduction < T.INCOMPLETE_PEAK_ARM
    ) {
      score -= 15
    }
    if (
      typeof jj.peakHipAbductionApprox === 'number' &&
      jj.peakHipAbductionApprox < T.INCOMPLETE_PEAK_LEG
    ) {
      score -= 10
    }
    return Math.max(0, Math.round(score))
  }

  if (exerciseType === 'high_knees') {
    errors.forEach((error) => {
      const d = HIGH_KNEES_DEDUCTIONS[error.key]
      score -= typeof d === 'number' ? d : SCORING.ERROR_DEDUCTION
      if (error.severity === 'high') score -= 5
      if (
        error.key === ERRORS.HIGH_KNEES_TRUNK_FORWARD &&
        exerciseThresholds?.TRUNK_FORWARD_LEAN_MAX_DEG != null &&
        angles?.trunkForwardLeanDeg != null
      ) {
        const over =
          angles.trunkForwardLeanDeg -
          exerciseThresholds.TRUNK_FORWARD_LEAN_MAX_DEG
        if (over > 0) score -= Math.min(15, Math.round(over * 1.1))
      }
      if (
        error.key === ERRORS.HIGH_KNEES_LATERAL_SWAY &&
        typeof repMetrics.highKneeRep?.maxLateralShiftAbs === 'number'
      ) {
        const maxS =
          exerciseThresholds?.LATERAL_HIP_SHIFT_MAX ??
          THRESHOLDS.HIGH_KNEES.LATERAL_HIP_SHIFT_MAX
        const over = repMetrics.highKneeRep.maxLateralShiftAbs - maxS
        if (over > 0) score -= Math.min(10, Math.round(over * 140))
      }
    })
    return Math.max(0, Math.round(score))
  }

  if (exerciseType === 'squat') {
    const T = exerciseThresholds ?? THRESHOLDS.SQUAT
    const hadSevereRounding = errors.some((e) => e.key === ERRORS.BACK_ROUNDING)
    errors.forEach((error) => {
      const d = SQUAT_DEDUCTIONS[error.key]
      score -= typeof d === 'number' ? d : SCORING.ERROR_DEDUCTION
      if (error.severity === 'high') score -= 5
      if (error.key === ERRORS.BACK_ROUNDING && angles?.spineAngle != null) {
        const deviation = Math.max(0, T.BACK_ROUNDING - angles.spineAngle)
        score -= Math.min(14, deviation * 0.55)
      }
      if (error.key === ERRORS.FORWARD_LEAN && exerciseThresholds?.TRUNK_FORWARD_MAX_DEG != null) {
        const tf = angles?.trunkForwardLeanDeg
        if (typeof tf === 'number') {
          const over = tf - exerciseThresholds.TRUNK_FORWARD_MAX_DEG
          if (over > 0) score -= Math.min(12, Math.round(over * 1.05))
        }
      }
      if (
        error.key === ERRORS.SQUAT_LATERAL_SWAY &&
        exerciseThresholds?.LATERAL_SWAY_MAX_DEG != null &&
        angles?.hipShoulderLateralDeg != null
      ) {
        const over =
          angles.hipShoulderLateralDeg - exerciseThresholds.LATERAL_SWAY_MAX_DEG
        if (over > 0) score -= Math.min(10, Math.round(over * 1.2))
      }
    })

    const bottom = T.BOTTOM_ANGLE
    const deepTarget = bottom - T.DEPTH_IDEAL_MARGIN
    if (typeof minAngleThisRep === 'number') {
      if (minAngleThisRep > deepTarget && minAngleThisRep <= bottom) {
        score -= Math.round(
          ((minAngleThisRep - deepTarget) / Math.max(1, bottom - deepTarget)) * 14,
        )
      }
    }

    const spineWarnHi = T.BACK_ROUNDING + 18
    if (
      !hadSevereRounding &&
      angles?.spineAngle != null &&
      angles.spineAngle > 0 &&
      angles.spineAngle < spineWarnHi
    ) {
      score -= Math.min(
        6,
        Math.round((spineWarnHi - angles.spineAngle) * 0.38),
      )
    }

    return Math.max(0, Math.round(score))
  }

  errors.forEach((error) => {
    score -= SCORING.ERROR_DEDUCTION
    if (error.severity === 'high') score -= 5
    if (error.key === ERRORS.BACK_ROUNDING && angles) {
      const deviation = Math.max(0, 165 - (angles.spineAngle || 0))
      score -= Math.min(15, deviation * 0.5)
    }
  })

  const bottomThresholds = {
    squat:    THRESHOLDS.SQUAT.BOTTOM_ANGLE,
    pushup:   THRESHOLDS.PUSHUP.BOTTOM_ANGLE,
    lunge:    THRESHOLDS.LUNGE.BOTTOM_ANGLE,
    deadlift: THRESHOLDS.DEADLIFT.BOTTOM_ANGLE,
  }
  const threshold =
    exerciseThresholds?.BOTTOM_ANGLE ?? bottomThresholds[exerciseType]
  if (
    threshold &&
    exerciseType !== 'dumbbell_shoulder_press' &&
    exerciseType !== 'dumbbell_bicep_curl' &&
    exerciseType !== 'dumbbell_hammer_curl' &&
    exerciseType !== 'dumbbell_lateral_raise' &&
    exerciseType !== 'jumping_jacks' &&
    exerciseType !== 'high_knees' &&
    minAngleThisRep > threshold
  ) {
    score -= SCORING.SHALLOW_DEDUCTION
  }

  return Math.max(0, Math.round(score))
}

/** Mean rep score; no reps → null (no score), never 0 or 100. Sessions use utils/sessionScoring.js. */
export const calculateSessionScore = (reps) => {
  if (!reps || reps.length === 0) return null
  return Math.round(reps.reduce((s, r) => s + (r.accuracy_score || 0), 0) / reps.length)
}

export const calculateInjuryRisk = (errors, consecutiveSameError = 0) => {
  let risk = 0
  errors.forEach((e) => {
    risk += e.severity === 'high' ? 10 : 5
  })
  if (consecutiveSameError >= 3) risk += 20
  return Math.min(100, risk)
}

export const getScoreLabel = (score) => {
  if (score >= 90) return { label: 'Excellent',         color: 'text-green-400' }
  if (score >= 75) return { label: 'Good',              color: 'text-brand' }
  if (score >= 60) return { label: 'Needs Improvement', color: 'text-amber-400' }
  return               { label: 'Poor',              color: 'text-red-400' }
}

export const getRiskLevel = (score) => {
  if (score <= 30) return { level: 'Low',      color: 'text-green-400', bg: 'bg-green-900/40',  dot: 'bg-green-400' }
  if (score <= 60) return { level: 'Moderate', color: 'text-amber-400', bg: 'bg-amber-900/40',  dot: 'bg-amber-400' }
  return               { level: 'High',     color: 'text-red-400',   bg: 'bg-red-900/40',    dot: 'bg-red-400' }
}
