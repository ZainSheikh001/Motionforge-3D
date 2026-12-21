/**
 * Athlete performance metrics — post-processing of a saved session record only (the per-rep
 * data the engine already produced: valid, accuracy_score, key_metric, active_seconds). No
 * pose / engine logic here. Athlete-mode sessions only (record.athlete_metrics).
 *
 *   reps_per_min     valid reps / active minutes
 *   consistency_pct  share of valid reps whose key_metric is within ±10% of the session's
 *                    median valid-rep key_metric (how evenly deep / high the reps were)
 *   fatigue          mean accuracy of the first third of valid reps vs the last third; a drop
 *                    of ≥ 10 points → "Your form dropped in the last reps; rest longer between sets."
 *                    null (hidden) with fewer than FATIGUE_MIN_REPS valid reps
 *   challenge        "Max reps in 60 s": { duration_s, score (valid reps), personal_best, new_best }
 */
export const ATHLETE_METRICS = {
  CONSISTENCY_BAND: 0.1,
  CONSISTENCY_MIN_REPS: 3,
  FATIGUE_MIN_REPS: 6,
  FATIGUE_DROP: 10,
  FATIGUE_MESSAGE: 'Your form dropped in the last reps; rest longer between sets.',
  CHALLENGE_SECONDS: 60,
}

const round1 = (x) => Math.round(x * 10) / 10
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const isNum = (x) => typeof x === 'number' && Number.isFinite(x)

export function repsPerMinute(validReps, activeSeconds) {
  if (!isNum(activeSeconds) || activeSeconds <= 0) return null
  return round1(validReps / (activeSeconds / 60))
}

export function consistencyPct(validReps) {
  const km = validReps.map((r) => r.key_metric).filter(isNum)
  if (km.length < ATHLETE_METRICS.CONSISTENCY_MIN_REPS) return null
  const med = median(km)
  const band = Math.abs(med) * ATHLETE_METRICS.CONSISTENCY_BAND
  return Math.round((100 * km.filter((x) => Math.abs(x - med) <= band).length) / km.length)
}

export function fatigueCheck(validReps) {
  const acc = validReps.map((r) => r.accuracy_score).filter(isNum)
  if (acc.length < ATHLETE_METRICS.FATIGUE_MIN_REPS) return null
  const n = Math.floor(acc.length / 3)
  const first = round1(mean(acc.slice(0, n)))
  const last = round1(mean(acc.slice(-n)))
  const drop = round1(first - last)
  return { first_third_accuracy: first, last_third_accuracy: last, drop,
    message: drop >= ATHLETE_METRICS.FATIGUE_DROP ? ATHLETE_METRICS.FATIGUE_MESSAGE : null }
}

/** athlete_metrics for a session record (null for any other mode). */
export function computeAthleteMetrics(record, { challenge = null } = {}) {
  if (!record || record.mode !== 'athlete') return null
  const valid = (record.reps ?? []).filter((r) => r.valid)
  return {
    reps_per_min: repsPerMinute(valid.length, record.active_seconds),
    consistency_pct: consistencyPct(valid),
    fatigue: fatigueCheck(valid),
    challenge: challenge ?? null,
  }
}

// ── 60-second challenge: personal best per user and exercise ────────────────────────────
// The SERVER decides the personal best (the highest saved challenge score for the exercise —
// the same on every browser / device; POST /sessions/complete fills previous_best /
// personal_best / new_best). This device only keeps the last best the server reported, as an
// offline fallback for the summary until the session syncs.
const pbKey = (userId) => `mf_pb_60s:${userId ?? 'anon'}`

/** The provisional challenge result built on the device (replaced by the server's on sync). */
export function challengeResult(score, cachedBest, durationS = ATHLETE_METRICS.CHALLENGE_SECONDS) {
  const prev = isNum(cachedBest) ? cachedBest : null
  const newBest = prev == null || score > prev
  return { duration_s: durationS, score, personal_best: newBest ? score : prev, previous_best: prev, new_best: newBest }
}

/** Offline fallback cache of the server's personal best. */
export function cachePersonalBest(storage, userId, exercise, best) {
  if (!isNum(best)) return
  try {
    const map = JSON.parse(storage.getItem(pbKey(userId)) ?? '{}') ?? {}
    map[exercise] = best
    storage.setItem(pbKey(userId), JSON.stringify(map))
  } catch { /* storage unavailable */ }
}

export function getCachedPersonalBest(storage, userId, exercise) {
  try { const v = JSON.parse(storage.getItem(pbKey(userId)) ?? '{}')?.[exercise]; return isNum(v) ? v : null } catch { return null }
}

/** Seconds left in a challenge started at startedAtMs (never below 0). */
export const challengeRemaining = (startedAtMs, nowMs, total = ATHLETE_METRICS.CHALLENGE_SECONDS) =>
  Math.max(0, total - Math.floor((nowMs - startedAtMs) / 1000))

/** One line for History rows: "18.5 reps/min · 80% consistent · 60 s challenge: 21 (PB)". */
export function athleteSummaryText(m) {
  if (!m) return null
  const parts = []
  if (m.reps_per_min != null) parts.push(`${m.reps_per_min} reps/min`)
  if (m.consistency_pct != null) parts.push(`${m.consistency_pct}% consistent`)
  if (m.challenge) parts.push(`${m.challenge.duration_s} s challenge: ${m.challenge.score}${m.challenge.new_best ? ' (PB)' : ''}`)
  return parts.length ? parts.join(' · ') : null
}
