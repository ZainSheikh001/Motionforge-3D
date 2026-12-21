/**
 * Session scoring + outcome — ONE definition, used by the live page (running score), the
 * session record (saved score + outcome) and the summary (what to show). Pure, no React.
 *
 *   Rep attempt      any detected movement cycle of the selected exercise, valid or rejected
 *   Rep score        the validator's per-rep accuracy; a rejected rep scores at most
 *                    SESSION_SCORING.REJECTED_REP_MAX, one rejected as a different movement = 0
 *   Overall score    mean rep score over ALL attempts; 0 attempts → null ("No score"), never a
 *                    default 100 or 0. Wrong-exercise time over SESSION_SCORING.MISMATCH_CAP_SHARE of
 *                    active time caps it at 100 × (1 − share)
 *   Outcome          completed · needs_work · wrong_exercise · no_movement · too_short
 *                    completed = ≥ 1 valid rep and ≥ 20 s active, whatever the score (low scores
 *                    are shown, not hidden: only `completed` counts toward analytics and streaks)
 */
import { SESSION_SCORING as S, ERROR_LABELS, REP_REJECT_LABELS } from './constants'
import { MOVEMENT_SPECS } from './movementSpecs'
import { getScoreLabel } from './accuracyScorer'
import { isVisibleExercise } from './exerciseCatalog'

const r1 = (x) => Math.round(x * 10) / 10
const label = (key) => EXERCISE_NAMES[key] ?? key

// (local copy of the display names — exerciseCatalog imports MODES from constants too, but this
// keeps the module free of catalog styling)
const EXERCISE_NAMES = {
  squat: 'Squat', deadlift: 'Deadlift', dumbbell_bicep_curl: 'Dumbbell Bicep Curl', hip_thrust: 'Hip Thrust',
  pushup: 'Push-up', dumbbell_side_bend: 'Dumbbell Side Bend', dumbbell_bent_over_row: 'Bent-over Dumbbell Row',
  dumbbell_shoulder_press: 'Dumbbell Shoulder Press',   // display name only (2026-12-05)
  posture_analysis: 'Posture Analysis',
}

/** A rep's contribution to the session score. */
export function repScore(rep) {
  if (!rep.valid && rep.rejected_reason === 'different_movement') return 0
  const acc = typeof rep.accuracy_score === 'number' ? rep.accuracy_score : 0
  // a rep that wasn't counted never scores like good form (a shallow squat keeps ~90 rep
  // accuracy in the validator — only the range penalty applies)
  return rep.valid ? acc : Math.min(acc, S.REJECTED_REP_MAX)
}

/**
 * @param reps            all rep attempts so far [{ valid, rejected_reason, accuracy_score }]
 * @param activeSeconds   time with a body detected and not paused
 * @param mismatchSeconds time a wrong-exercise mismatch was active
 * @returns { score: number | null, rawScore, attempts, valid, mismatchShare, capped, reason }
 */
export function scoreSession({ reps = [], activeSeconds = 0, mismatchSeconds = 0 }) {
  const attempts = reps.length
  const valid = reps.filter((r) => r.valid).length
  const mismatchShare = activeSeconds > 0 ? Math.min(1, Math.max(0, mismatchSeconds / activeSeconds)) : 0
  if (attempts === 0) {
    return { score: null, rawScore: null, attempts, valid, mismatchShare, capped: false, reason: 'no_attempts' }
  }
  const rawScore = r1(reps.reduce((a, r) => a + repScore(r), 0) / attempts)
  let score = rawScore
  let capped = false
  if (mismatchShare > S.MISMATCH_CAP_SHARE) {
    const cap = r1(100 * (1 - mismatchShare))
    if (cap < score) { score = cap; capped = true }
  }
  return { score, rawScore, attempts, valid, mismatchShare, capped, reason: null }
}

/**
 * @returns { outcome, reason } — reason refines the message ('out_of_frame', 'still', …)
 */
export function sessionOutcome({
  attempts, valid, score, activeSeconds = 0, durationSeconds = 0, mismatchShare = 0,
  movingShare = null, outOfFrameShare = 0, isPosture = false,
}) {
  if (attempts === 0 && outOfFrameShare > S.OUT_OF_FRAME_SHARE && durationSeconds >= S.MIN_ACTIVE_S) {
    return { outcome: 'no_movement', reason: 'out_of_frame' }
  }
  if (activeSeconds < S.MIN_ACTIVE_S) return { outcome: 'too_short', reason: null }
  if (isPosture) return score == null ? { outcome: 'no_movement', reason: 'out_of_frame' } : { outcome: 'completed', reason: null }
  if (valid >= 1) return { outcome: 'completed', reason: score != null && score < S.LOW_SCORE ? 'low_score' : null }
  if (valid === 0 && mismatchShare > S.WRONG_EXERCISE_SHARE) return { outcome: 'wrong_exercise', reason: null }
  if (attempts === 0) {
    return (movingShare ?? 0) < S.STILL_MOVING_SHARE
      ? { outcome: 'no_movement', reason: 'still' }
      : { outcome: 'wrong_exercise', reason: 'no_attempts' }
  }
  return { outcome: 'needs_work', reason: 'no_valid_reps' }
}

/** Label for a score — null is "No score", never a band. */
export function scoreLabel(score) {
  if (score == null) return { label: 'No score', color: 'text-muted' }
  return getScoreLabel(score)
}

/** Whether this session can earn XP at all. The amounts, levels and badges come from the
 *  backend (POST /sessions/complete → gamification_events) — never computed here. */
export function xpEligibility(record) {
  return record.outcome === 'completed' && (record.reps_valid ?? 0) > 0
    ? { eligible: true, message: null }
    : { eligible: false, message: 'No XP: no valid reps this session' }
}

const baseKey = (k) => String(k).replace(/_(left|right|body)$/, '')

/** Error cues that fired, left/right merged, most frequent first. */
export function errorList(errorCounts = {}) {
  const m = {}
  for (const [k, n] of Object.entries(errorCounts)) {
    const b = baseKey(k)
    m[b] = (m[b] ?? 0) + n
  }
  return Object.entries(m).sort((a, b) => b[1] - a[1])
    .map(([key, count]) => ({ key, count, label: ERROR_LABELS[key] ?? key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) }))
}

/** The spec's own cue text for a check / rejection reason (the live cue library). */
export function cueFor(exercise, key) {
  const spec = MOVEMENT_SPECS[exercise]
  const b = baseKey(key)
  if (!spec) return null
  if (b === 'range' || b === 'partial_range') return spec.rangeCue ?? 'Go through the full range of motion'
  if (b === 'different_movement') return `Stay with the ${label(exercise).toLowerCase()} movement — or pick the exercise you're doing`
  const stab = (spec.stabilizers ?? []).find((s) => s.id === b) ?? (spec.stabilizers ?? []).find((s) => s.reason === b)
  if (stab?.cue) return stab.cue
  const forb = (spec.forbidden ?? []).find((f) => f.id === b)
  return forb?.cue ?? null
}

const CAMERA_TIPS = [
  'Stand 1.5–2.5 m from the camera with your whole body in frame',
  'Use a bright room — light in front of you, not behind',
  'Prop the camera at waist height so it sees head to feet',
]

/** 1–3 tips from the top rejection reasons and errors (or camera tips when nothing was seen). */
export function adviceFor(record) {
  if (record.outcome === 'no_movement') return CAMERA_TIPS
  if (record.outcome === 'too_short') return ['Do at least 20 s of the exercise so it can be scored']
  const tips = []
  const seen = new Set()
  const add = (text) => { if (text && !seen.has(text) && tips.length < 3) { seen.add(text); tips.push(text) } }
  const ex = record.exercise_type
  const attempts = (record.reps_valid ?? 0) + (record.reps_rejected ?? 0)
  const reasons = Object.entries(record.rejected_reasons ?? {}).sort((a, b) => b[1] - a[1])
  if (record.outcome === 'wrong_exercise') add(cueFor(ex, 'different_movement'))
  for (const [reason, n] of reasons) {
    const cue = cueFor(ex, reason)
    if (!cue) continue
    const share = attempts ? n / attempts : 0
    const lead = reason === 'partial_range'
      ? (share >= 0.5 ? 'Most reps were too shallow' : `${n} ${n === 1 ? 'rep was' : 'reps were'} too shallow`)
      : `${n} ${n === 1 ? 'rep' : 'reps'} not counted (${REP_REJECT_LABELS[reason] ?? reason.replace(/_/g, ' ')})`
    add(`${lead}: ${cue.charAt(0).toLowerCase()}${cue.slice(1)}`)
  }
  for (const e of errorList(record.error_counts)) add(cueFor(ex, e.key) && `${e.label} (${e.count}×): ${cueFor(ex, e.key)}`)
  // a low-scoring completed session always gets advice, even with nothing specific to name
  if (!tips.length && record.accuracy_avg != null && record.accuracy_avg < S.LOW_SCORE) {
    add('Slow down and control each rep through the full range — form counts more than rep count')
  }
  return tips
}

const isLow = (r) => r.accuracy_avg != null && r.accuracy_avg < S.LOW_SCORE

/** Outcomes that never show a score — there was too little / no / the wrong exercise to score.
 *  (needs_work keeps its low score: attempts were made.) */
export const SCORE_HIDDEN_OUTCOMES = ['too_short', 'no_movement', 'wrong_exercise']

/** The score a list row or summary may show: null ("No score") for the outcomes above, and for
 *  an old incomplete row without an outcome — never a green 100 % for a session that didn't count. */
export function shownScore(row) {
  if (row?.accuracy_avg == null) return null
  if (SCORE_HIDDEN_OUTCOMES.includes(row.outcome)) return null
  if (!row.outcome && row.status === 'incomplete') return null
  return row.accuracy_avg
}

const HEADLINES = {
  completed: (r) => (isLow(r) ? 'Session complete: keep practising' : 'Session Complete'),
  needs_work: () => 'Session ended — no reps counted',
  wrong_exercise: (r) => `This didn't look like a ${label(r.exercise_type)}`,
  no_movement: () => "We couldn't see a workout",
  too_short: () => 'Session too short to score',
}

/** Most common selectable exercise the wrong-exercise detector named, else null. */
function detectedAs(record) {
  const n = {}
  for (const e of record.mismatch_episodes ?? []) {
    if (e.detected_as && MOVEMENT_SPECS[e.detected_as] && isVisibleExercise(e.detected_as) && e.detected_as !== record.exercise_type) n[e.detected_as] = (n[e.detected_as] ?? 0) + (e.duration_ms ?? 0)
  }
  const best = Object.entries(n).sort((a, b) => b[1] - a[1])[0]
  return best ? best[0] : null
}

/**
 * Everything the summary shows, from the saved record only (formatting, no new numbers).
 * Old records without `outcome` get it derived from the same rules.
 */
export function summaryView(record) {
  const attempts = (record.reps_valid ?? 0) + (record.reps_rejected ?? 0)
  const mismatchSeconds = Math.round((record.mismatch_episodes ?? []).reduce((a, e) => a + (e.duration_ms ?? 0), 0) / 1000)
  const outcome = record.outcome ?? sessionOutcome({
    attempts, valid: record.reps_valid ?? 0, score: record.accuracy_avg, activeSeconds: record.active_seconds,
    durationSeconds: record.duration_seconds, mismatchShare: record.active_seconds ? mismatchSeconds / record.active_seconds : 0,
    isPosture: record.exercise_type === 'posture_analysis',
  }).outcome
  const r = { ...record, outcome }
  const score = shownScore({ ...record, outcome })
  const sl = scoreLabel(score)
  const det = detectedAs(r)
  const noScoreWhy = score != null ? null
    : outcome === 'too_short' ? 'Too little activity to score'
      : outcome === 'wrong_exercise' && attempts > 0 ? "Mostly a different movement, so it isn't scored"
        : `No ${label(r.exercise_type).toLowerCase()} reps were detected`
  const sub = {
    completed: `${r.reps_valid} ${r.reps_valid === 1 ? 'rep' : 'reps'} counted` + (isLow(r) ? ` · form score below ${S.LOW_SCORE}% — check the tips below` : ''),
    needs_work: `${attempts} ${attempts === 1 ? 'attempt' : 'attempts'}, none counted`,
    wrong_exercise: det ? `It looked like ${label(det)}` : 'It looked like a different movement',
    no_movement: r.outcome_reason === 'still' ? 'You stayed still — no exercise movement was detected' : 'Your body was mostly out of the camera view',
    too_short: `Only ${r.active_seconds ?? 0} s of activity — at least ${S.MIN_ACTIVE_S} s is needed for a score`,
  }[outcome]
  const reasons = Object.entries(r.rejected_reasons ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([reason, count]) => ({ reason, count, label: (REP_REJECT_LABELS[reason] ?? reason.replace(/_/g, ' ')).split(' — ')[0] }))
  return {
    outcome,
    headline: HEADLINES[outcome](r),
    sub,
    // the trophy only for a celebrated session (score ≥ CELEBRATE_SCORE); otherwise neutral
    icon: { completed: isLow(r) ? 'warn' : score != null && score >= S.CELEBRATE_SCORE ? 'trophy' : 'check', needs_work: 'warn', wrong_exercise: 'warn', no_movement: 'camera', too_short: 'clock' }[outcome],
    celebrate: outcome === 'completed' && score != null && score >= S.CELEBRATE_SCORE,
    score: {
      value: score,
      text: score == null ? 'No score' : `${Math.round(score)}%`,
      label: sl.label,
      color: sl.color,
      note: score == null ? noScoreWhy : (mismatchSeconds && r.active_seconds && mismatchSeconds / r.active_seconds > S.MISMATCH_CAP_SHARE
        ? `Capped — different movement for ${mismatchSeconds} s of ${r.active_seconds} s` : null),
    },
    reps: { valid: r.reps_valid ?? 0, notCounted: r.reps_rejected ?? 0, attempts, reasons },
    errors: errorList(r.error_counts).slice(0, 6),
    mismatch: mismatchSeconds > 0 ? { seconds: mismatchSeconds, detectedAs: det ? label(det) : null, episodes: (r.mismatch_episodes ?? []).length } : null,
    duration: { active: r.active_seconds ?? 0, total: r.duration_seconds ?? 0 },
    xp: xpEligibility(r),
    advice: adviceFor(r),
    actions: outcome === 'wrong_exercise' ? ['switch', 'retry'] : outcome === 'no_movement' || outcome === 'too_short' ? ['retry'] : [],
  }
}
