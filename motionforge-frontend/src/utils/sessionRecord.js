/**
 * The session record — the ONE payload saved at End Workout (claude.md "Session record").
 * Built here from the live session's summary; the summary page, the outbox and the backend
 * all use this same object, so the numbers can't disagree.
 *
 * Per-rep and per-session summaries only: never landmarks, angle streams or video.
 */
import { APP_VERSION, SESSION_SCORING } from './constants'
import { repScore, scoreSession, sessionOutcome } from './sessionScoring'

export const SESSION_COMPLETED_MIN_ACTIVE_S = 20
export const SESSION_COMPLETED_MIN_VALID_REPS = 1

const VIEWS = new Set(['front', 'side', 'diagonal'])
const SIDES = new Set(['left', 'right', 'both', 'body'])

/** RFC 4122 v4 — crypto.randomUUID where available. */
export function newClientSessionId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  const b = Array.from({ length: 16 }, () => Math.floor(Math.random() * 256))
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80
  const h = b.map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export function localTimezone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' }
}

/** Counts toward dashboard / analytics / streaks only when the outcome is `completed`
 *  (records from before outcomes existed: ≥ 20 s active and ≥ 1 valid rep). */
export function isCompleted(record) {
  const base = (record?.active_seconds ?? 0) >= SESSION_COMPLETED_MIN_ACTIVE_S &&
    (record?.reps_valid ?? 0) >= SESSION_COMPLETED_MIN_VALID_REPS
  // same rule as the backend (sessions.service.status_of): a set that reached its reps target
  // (≥ SET_MIN_REPS valid) counts even when shorter than 20 s — an unsynced record used to
  // show as incomplete until it synced (QA defect D-3)
  const ok = base || setReached(record)
  return record?.outcome ? record.outcome === 'completed' && ok : ok
}

/** The record ran a set and reached its reps (≥ SET_MIN_REPS valid) — backend set_reached(). */
export function setReached(record) {
  const t = record?.target
  return !!(record?.target_reached && t && record?.set_number &&
    (record?.reps_valid ?? 0) >= Math.max(SET_MIN_REPS, t.reps ?? 0))
}

const r1 = (x) => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 10) / 10 : null)
const clampPct = (x) => (x == null ? null : Math.max(0, Math.min(100, r1(x))))

/**
 * @param o.clientSessionId  UUID created at Start
 * @param o.startedAt / o.endedAt  Date
 * @param o.activeMs        ms with a body detected and not paused
 * @param o.mode            profile mode (gym / athlete / rehab / posture)
 * @param o.exerciseType    one of the selectable keys (or posture_analysis)
 * @param o.summary         movementSession.summary() — null for posture analysis
 * @param o.sessionStartPerf performance.now() at Start (for mismatch episode offsets)
 * @param o.postureScore    posture analysis only: mean posture score over the analysed frames
 * @param o.frameStats      { movingShare, outOfFrameShare } when there's no movement summary
 * @param o.injury          { score, level, flags } from the live injury tracker
 * @param o.plan            { date, plan_week, reps_target } | null
 * @param o.sets            setTracker.setRecordFields(): { target, source, set_number,
 *                          target_reached, group_id } — one set = one session
 */
/** A reached set needs at least this many valid reps to count as completed when short. */
export const SET_MIN_REPS = 5

export function buildSessionRecord(o) {
  const s = o.summary
  const reps = (s?.reps ?? []).slice(0, 500).map((r) => ({
    rep_number: r.valid ? r.rep_number : null,
    valid: !!r.valid,
    rejected_reason: r.valid ? null : (r.rejected_reason ?? null),
    // a rep rejected as a different movement scores 0 (sessionScoring.repScore)
    accuracy_score: clampPct(repScore({ valid: !!r.valid, rejected_reason: r.rejected_reason, accuracy_score: clampPct(r.accuracy_score) ?? 0 })),
    duration_ms: Number.isFinite(r.duration_ms) ? Math.round(r.duration_ms) : null,
    key_metric: r1(r.key_metric),
    side: SIDES.has(r.side) ? r.side : (r.side === 'body' ? 'body' : null),
    errors: (r.errors_detail ?? []).slice(0, 50).map((e) => ({
      key: String(e.key).slice(0, 64),
      first_ms: Math.max(0, Math.round(e.first_seen_ms ?? 0)),
      peak_severity: e.peak != null ? Math.max(0, Math.min(100, r1(e.peak))) : null,
      duration_ms: e.duration_ms != null ? Math.max(0, Math.round(e.duration_ms)) : null,
    })),
    ...(r.extra ? { extra: r.extra } : {}),
  }))
  const valid = reps.filter((r) => r.valid)
  const rejectedReasons = {}
  for (const r of reps) if (!r.valid && r.rejected_reason) rejectedReasons[r.rejected_reason] = (rejectedReasons[r.rejected_reason] ?? 0) + 1
  const started = o.startedAt instanceof Date ? o.startedAt : new Date(o.startedAt)
  const ended = o.endedAt instanceof Date ? o.endedAt : new Date(o.endedAt)
  const activeSeconds = Math.max(0, Math.round((o.activeMs ?? 0) / 1000))
  const durationSeconds = Math.max(0, Math.round((ended - started) / 1000))
  const episodes = (s?.mismatchEpisodes ?? []).map((e) => ({
    detected_as: e.detected_as ?? null,
    start_ms: Math.max(0, Math.round(e.start - (o.sessionStartPerf ?? e.start))),
    duration_ms: Math.max(0, Math.round(e.duration_ms ?? 0)),
  }))
  // Overall Form Score: mean over ALL attempts, wrong-exercise cap; no attempts → null (never a default)
  const isPosture = o.exerciseType === 'posture_analysis'
  const scored = scoreSession({ reps, activeSeconds, mismatchSeconds: episodes.reduce((a, e) => a + e.duration_ms, 0) / 1000 })
  const score = isPosture ? (o.postureScore != null && activeSeconds > 0 ? clampPct(o.postureScore) : null) : scored.score
  // a set that reached its reps target is a completed session even when shorter than the
  // too-short time (≥ SET_MIN_REPS valid reps): judged as if the minimum time were met — every
  // other outcome rule (and reason, e.g. low_score) is unchanged
  const setDone = !!(o.sets?.target_reached && o.sets?.target && valid.length >= Math.max(SET_MIN_REPS, o.sets.target.reps))
  const { outcome, reason } = sessionOutcome({
    attempts: scored.attempts, valid: scored.valid, score,
    activeSeconds: setDone ? Math.max(activeSeconds, SESSION_SCORING.MIN_ACTIVE_S) : activeSeconds, durationSeconds,
    mismatchShare: scored.mismatchShare, movingShare: s?.movingShare ?? o.frameStats?.movingShare ?? null,
    outOfFrameShare: s?.outOfFrameShare ?? o.frameStats?.outOfFrameShare ?? 0, isPosture,
  })
  // joint scope (2026-12-06): a movement session's injury summary is recomputed here from the record itself (its real
  // active time and wrong-exercise time), so the saved record, the Summary card and the body map agree
  const viewOf = VIEWS.has(s?.dominantView) ? s.dominantView : null
  const scoped = o.injury && !isPosture
    ? sessionInjury({ exercise: o.exerciseType, reps, activeMs: activeSeconds * 1000,
      mismatchMs: episodes.reduce((a, e) => a + e.duration_ms, 0), cameraView: viewOf })
    : null
  const inj = scoped ?? o.injury
  const injury = inj
    ? {
        overall_score: clampPct(inj.score),
        overall_level: inj.level ?? null,
        regions: inj.regions ?? {},
        flags: (inj.flags ?? []).slice(0, 50),
      }
    : null
  return {
    client_session_id: o.clientSessionId,
    started_at: started.toISOString(),
    ended_at: ended.toISOString(),
    timezone: o.timezone ?? localTimezone(),
    duration_seconds: durationSeconds,
    active_seconds: activeSeconds,
    mode: ['gym', 'athlete', 'rehab', 'posture'].includes(o.mode) ? o.mode : 'gym',
    exercise_type: o.exerciseType,
    camera_view: VIEWS.has(s?.dominantView) ? s.dominantView : null,
    plan: o.plan ?? null,
    reps_valid: valid.length,
    reps_rejected: reps.length - valid.length,
    rejected_reasons: rejectedReasons,
    accuracy_avg: score,
    outcome,
    outcome_reason: reason,
    accuracy_best_rep: reps.length ? Math.max(...reps.map((r) => r.accuracy_score)) : null,
    reps,
    error_counts: { ...(s?.errorCounts ?? {}) },
    mismatch_episodes: episodes,
    injury,
    // one set = one session (utils/setTracker): null for the 60-s challenge / no target
    target: o.sets?.target ?? null,
    source: o.sets?.source ?? null,
    set_number: o.sets?.set_number ?? null,
    target_reached: o.sets?.target_reached ?? null,
    group_id: o.sets?.group_id ?? null,
    app_version: APP_VERSION,
  }
}

/** Input for workoutPlanGenerator.deriveCompletionEntry (plan completion map). */
export function recordToPlanInput(record) {
  return {
    exerciseType: record.exercise_type,
    repCount: record.reps_valid,
    accuracy: record.accuracy_avg ?? null,   // null = no score — never treated as 0 or 100
    durationMs: (record.duration_seconds ?? 0) * 1000,
  }
}

export { regionOf, sessionInjury } from './injuryRisk'
import { regionOf, sessionInjury } from './injuryRisk'

/**
 * Posture analysis only (movement exercises use injuryRisk.sessionInjury — the running session
 * score): the record's injury summary from a 0–100 score and the session's error counts.
 */
export function injuryForRecord(score, errorCounts = {}) {
  if (score == null) return null
  const level = score <= 30 ? 'LOW' : score <= 60 ? 'MODERATE' : 'HIGH'
  const regions = {}
  for (const [k, n] of Object.entries(errorCounts)) regions[regionOf(k)] = (regions[regionOf(k)] ?? 0) + n
  const flags = []
  const top = Object.entries(errorCounts).sort((a, b) => b[1] - a[1])[0]
  if (level === 'HIGH' && top) {
    flags.push({ risk_level: 'high', body_part: regionOf(top[0]),
      description: `Repeated ${top[0].replace(/_(left|right)$/, '').replace(/_/g, ' ')} (${top[1]}×) — injury risk reached HIGH` })
  }
  return { score, level, regions, flags }
}
