/**
 * Expected calories for a PLANNED workout, before starting (SRS gap E) — a preview only; the Session Summary shows the
 * actual estimate from real reps and active time (utils/calories.summaryCalories).
 *
 * ACTIVE time only = planned sets × reps × SECONDS_PER_REP (no rest between sets, like the Summary's active time);
 * then the same FE-1 formula (utils/calories.sessionKcal: MET by pace × body weight × hours; 70 kg when no weight).
 * The preview is therefore comparable with the sum of the sets' Session Summaries.
 * DESIGN CHOICE: 3 s per rep for every exercise (a controlled tempo; not from a published source — the ACSM 2009
 * position stand's tempo wording could not be verified).
 * Wording: neutral and informative only; calories never change the workout.
 */
import { sessionKcal } from './calories'

export const SECONDS_PER_REP = 3

export function plannedKcal({ exercise, sets, reps }, weightKg) {
  if (!sets || !reps) return null
  const seconds = sets * reps * SECONDS_PER_REP               // active time only (rest between sets not counted)
  const r = sessionKcal(exercise, sets * reps, seconds, weightKg)
  return r ? { ...r, kcal: Math.round(r.kcal), seconds } : null
}

/** "≈ 42 kcal (estimate)" under Today's plan, or null. */
export const plannedText = (target, exercise, weightKg) => {
  const r = target ? plannedKcal({ exercise, ...target }, weightKg) : null
  return r ? `≈ ${r.kcal} kcal (estimate)` : null
}

/** The day's planned total over today's plan exercises ([{ key, volume: { sets, reps, rest_s } }]) → number or null. */
export function dayPlannedKcal(exercises, weightKg) {
  const parts = (exercises ?? []).map((e) => plannedKcal({ exercise: e.key, ...(e.volume ?? {}) }, weightKg)).filter(Boolean)
  return parts.length ? parts.reduce((s, p) => s + p.kcal, 0) : null
}
