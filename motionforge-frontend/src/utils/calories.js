/**
 * Calories burned per session (SRS FE-1) — pure, the mirror of motionforge-backend/app/analytics/calories.py
 * (parity-tested: same METs, codes, paces and default weight). docs/srs_gaps_check.md.
 *
 * kcal = MET × body weight (kg) × active hours; the MET follows the pace (valid reps per active minute) inside the
 * exercise's 2024 Compendium range: general 02056 3.0 → high 02057 6.5 (bodyweight), 02054 3.5 → 02050 6.0 (dumbbell).
 * DESIGN CHOICES: the pace thresholds and the 70 kg default.
 */
const BODYWEIGHT = { met: [3.0, 6.5], codes: ['02056', '02057'], pace: [10, 30] }
const DUMBBELL = { met: [3.5, 6.0], codes: ['02054', '02050'], pace: [8, 20] }
export const MET_RANGE = {
  squat: BODYWEIGHT, pushup: BODYWEIGHT,
  dumbbell_bicep_curl: DUMBBELL, dumbbell_bent_over_row: DUMBBELL, dumbbell_side_bend: DUMBBELL,
  deadlift: DUMBBELL, hip_thrust: DUMBBELL,
  dumbbell_shoulder_press: DUMBBELL,   // 2026-12-05: free-weight range 02054 / 02050 (no press-specific Compendium entry)
}
export const DEFAULT_WEIGHT_KG = 70

export function metFor(exercise, validReps, activeSeconds) {
  const r = MET_RANGE[exercise]
  if (!r) return null
  const [lo, hi] = r.met
  const [p0, p1] = r.pace
  if (!validReps || !activeSeconds) return lo
  const pace = validReps / (activeSeconds / 60)
  const share = Math.min(Math.max((pace - p0) / (p1 - p0), 0), 1)
  return Math.round((lo + (hi - lo) * share) * 100) / 100
}

/** { kcal, met, weightKg, defaultWeight } or null (no MET / no active time). */
export function sessionKcal(exercise, validReps, activeSeconds, weightKg) {
  const met = metFor(exercise, validReps, activeSeconds)
  if (met == null || !activeSeconds) return null
  const kg = weightKg ? Number(weightKg) : DEFAULT_WEIGHT_KG
  return { kcal: Math.round(met * kg * (activeSeconds / 3600) * 10) / 10, met, weightKg: kg, defaultWeight: !weightKg }
}

/** The Session Summary line — completed sessions only (incomplete ones show nothing). */
export function summaryCalories(record, weightKg) {
  if (!record || record.outcome !== 'completed') return null
  const r = sessionKcal(record.exercise_type, record.reps_valid, record.active_seconds, weightKg)
  if (!r) return null
  return {
    ...r,
    text: `≈ ${Math.round(r.kcal)} kcal burned (estimate)`,
    note: r.defaultWeight ? `Based on ${DEFAULT_WEIGHT_KG} kg; add your weight in Profile for accuracy.` : `Based on ${r.weightKg} kg, your pace and active time.`,
  }
}
