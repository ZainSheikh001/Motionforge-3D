/**
 * Session injury risk — a RUNNING score over the whole session (claude.md "Injury Risk"):
 *   each form error            +5   (rising edge: a fault held for 3 s counts once)
 *   each safety / high error   +10  (checks marked `safety` in movementSpecs, e.g. knee valgus)
 *   3 consecutive reps with the same error   +20 → flag raised
 *   capped at 100 · 0–30 LOW · 31–60 MODERATE · 61–100 HIGH
 * Range / mismatch bookkeeping keys aren't injury errors. Used for the live indicator AND the
 * saved record, so they always agree. (It used to be recomputed every frame from the errors on
 * screen only — the saved value was whatever showed at End Workout, and an error-free stretch
 * even counted as "3 consecutive" for +20.)
 */
import { INJURY, INJURY_EXERCISE_REGIONS } from './constants'
import { sessionJoints } from './injuryTracker'
import { MOVEMENT_SPECS } from './movementSpecs'

const NOT_INJURY = /^(range|partial_range|travel_|exercise_mismatch)/
const REGION_OF = [
  [/knee|valgus|heel/, 'knees'], [/lean|back|swing|hip_sag|hip_pike|bar_drift|torso|hinge/, 'lower_back'],
  [/elbow|arm|shoulder|shrug|flare|upper_arm|forearm/, 'shoulders'], [/head|neck/, 'neck'],
]

/** Body region for an error key (injury flags). */
export function regionOf(key) {
  const k = String(key)
  return (REGION_OF.find(([re]) => re.test(k)) ?? [null, 'general'])[1]
}

const baseKey = (k) => String(k).replace(/_(left|right|body)$/, '')
export const isInjuryError = (key) => !NOT_INJURY.test(String(key))

/** A safety check in this exercise's spec (or any spec, when the exercise is unknown). */
export function isSafetyError(exercise, key) {
  const b = baseKey(key)
  const specs = MOVEMENT_SPECS[exercise] ? [MOVEMENT_SPECS[exercise]] : Object.values(MOVEMENT_SPECS)
  return specs.some((s) => (s.stabilizers ?? []).some((c) => c.id === b && c.safety))
}

export const riskLevel = (score) => (score <= INJURY.LOW_THRESHOLD ? 'LOW' : score <= INJURY.HIGH_THRESHOLD ? 'MODERATE' : 'HIGH')

/** A live rep (movementSession) → the saved record's rep shape the tracker reads (sessionRecord.buildSessionRecord). */
export const trackerRep = (r) => ({
  valid: !!r.valid, rejected_reason: r.valid ? null : (r.rejected_reason ?? null),
  duration_ms: Number.isFinite(r.duration_ms) ? r.duration_ms : null,
  errors: (r.errors_detail?.length
    ? r.errors_detail.map((e) => ({ key: e.key, duration_ms: e.duration_ms ?? null }))
    : (r.errors_detected ?? r.errors ?? []).map((e) => (typeof e === 'string' ? { key: e } : e))),
})

/** Active time while the page's own clock isn't passed in: the span of the rep attempts so far, without the reps
 *  rejected as a different movement (an estimate — the saved record uses the real active time). */
export function repSpanMs(reps = []) {
  const ends = reps.map((r) => r.end_t ?? r.t).filter(Number.isFinite)
  if (!ends.length) return 0
  const first = reps.find((r) => Number.isFinite(r.end_t ?? r.t))
  const start = (first.end_t ?? first.t) - (first.duration_ms ?? 0)
  const mm = reps.filter((r) => r.rejected_reason === 'different_movement').reduce((a, r) => a + (r.duration_ms ?? 0), 0)
  return Math.max(0, Math.max(...ends) - start - mm)
}

/**
 * Joint scope (2026-12-06): the session's injury risk = the body map's own per-joint score (injuryTracker.sessionJoints:
 * time past a limit / active time + flags), for ONLY the joints this exercise loads (INJURY_EXERCISE_REGIONS), with the
 * same thresholds (Low ≤ 30, Medium ≤ 60, High > 60). Reps during a wrong-exercise mismatch never count, and neither do
 * cues (error counts aren't part of the score any more). The live indicator, the Summary card and the body map agree.
 *
 * @param exercise   the selected exercise
 * @param reps       rep attempts so far (movementSession reps, or saved record reps)
 * @param activeMs   active time (ms) when known; else the span of the reps (repSpanMs)
 * @param mismatchMs wrong-exercise time (ms) to leave out, when known
 * @returns { score, level ('LOW'|'MODERATE'|'HIGH'), regions: { joint: score }, joints: [{ region, score, level }], flags }
 */
export function sessionInjury({ exercise, reps = [], activeMs = null, mismatchMs = 0, cameraView = null }) {
  const active = activeMs != null ? activeMs : repSpanMs(reps)
  const record = { exercise_type: exercise, camera_view: cameraView, active_seconds: active / 1000,
    mismatch_episodes: mismatchMs ? [{ duration_ms: mismatchMs }] : [], reps: reps.map(trackerRep) }
  const j = sessionJoints(record)
  const joints = (j?.joints ?? []).map(({ region, score, level }) => ({ region, score, level }))
  const score = j?.worst ? j.worst.score : 0
  const flags = (j?.flags ?? []).map((f) => ({ risk_level: isSafetyError(exercise, f.key) ? 'high' : 'medium', body_part: f.region,
    description: `${f.key.replace(/_/g, ' ')} in ${INJURY.CONSECUTIVE_REPS_THRESHOLD} reps in a row` }))
  return { score, level: riskLevel(score), regions: Object.fromEntries(joints.map((x) => [x.region, x.score])), joints, flags }
}

/**
 * Joint scope (2026-12-06): "This session" per joint the exercise loads, live (LiveFlagBanner) — the same sessionInjury the
 * page's risk indicator reads (movementSession), on the same reps. Before the first rep: the joints, no scores.
 * `activeSeconds` (the page's active time) when given, else the span of the reps so far.
 */
export function liveJoints(exercise, reps = [], activeSeconds = null) {
  const loaded = INJURY_EXERCISE_REGIONS[exercise] ?? []
  if (!loaded.length) return { loaded, joints: [], flags: [] }
  const inj = sessionInjury({ exercise, reps, activeMs: activeSeconds != null ? activeSeconds * 1000 : null })
  return { loaded, joints: inj.joints, flags: inj.flags }
}
