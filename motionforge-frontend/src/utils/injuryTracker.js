/**
 * Injury module tracker (Part A) — pure; computed ONLY from saved session records (GET /sessions/{id}:
 * active_seconds, reps[] in attempt order with errors[{ key, duration_ms }], rejected_reason). It never
 * runs during a workout and never touches the engine: MOVEMENT_SPECS is only READ to know which checks
 * are safety checks. The backend (app/injury/tracker.py) computes the same summary; both are tested on
 * the same cases (motionforge-backend/tests/fixtures/injury_tracker_cases.json).
 *
 * Per session and region (knee | spine | shoulder):
 *   t_error  = time past a limit on that region's checks, summed per rep and capped at the rep's length
 *   t_high   = the same for safety checks only (spec `safety: true`, e.g. knee valgus)
 *   flags    = the same error on CONSECUTIVE_REPS_THRESHOLD reps in a row (HISTORY_CONSECUTIVE_THRESHOLD
 *              for a region in the user's injury history), once per streak
 *   score    = min(100, ERROR_TIME_WEIGHT × t_error / t_active + HIGH_TIME_WEIGHT × t_high / t_active
 *                       + RISK_PER_FLAG × flags)
 * Over TRACKER_WINDOW_DAYS: weight 0.5^(age_days / RECENCY_HALF_LIFE_DAYS); region = weighted mean;
 * overall = worst region; trend = newer half of the sessions vs the older half (< TREND_STEADY_POINTS =
 * steady); sessions under TRACKER_MIN_ACTIVE_S active (and posture analysis) skipped; fewer than
 * TRACKER_MIN_SESSIONS sessions → "not enough data" (never an invented score).
 * Simple Joint Health (2026-12-09): a joint's level is its form score's level; a Start check-in at another level resets the score (resetOf).
 */
import { INJURY as I, INJURY_REGION_OF_KEY, INJURY_EXERCISE_REGIONS, INJURY_IGNORED_CHECKS } from './constants'
import { MOVEMENT_SPECS } from './movementSpecs'

export const REGIONS = ['knee', 'spine', 'shoulder']
const LEVELS = ['Low', 'Medium', 'High']
const DAY_MS = 24 * 3600 * 1000

/** Safety checks per exercise, read from the specs (never edited). */
export const SAFETY_KEYS = Object.fromEntries(Object.entries(MOVEMENT_SPECS).map(([ex, s]) =>
  [ex, (s.stabilizers ?? []).filter((c) => c.safety).map((c) => c.id).sort()]))

/** A1 (2026-12-05): the rejection reasons of safety checks per exercise (spec `reason`, else the check id). */
export const SAFETY_REASONS = Object.fromEntries(Object.entries(MOVEMENT_SPECS).map(([ex, s]) =>
  [ex, [...new Set((s.stabilizers ?? []).filter((c) => c.safety).map((c) => c.reason ?? c.id))].sort()]))

/** A1: checks judged only in some camera views, per exercise ({ check id: views }) — squat knee valgus: front only. */
export const CHECK_VIEWS = (() => {
  const out = {}
  for (const [ex, s] of Object.entries(MOVEMENT_SPECS)) {
    for (const c of s.stabilizers ?? []) if (c.views) (out[ex] ??= {})[c.id] = [...c.views].sort()
  }
  return out
})()

/** DESIGN CHOICE (A1, 2026-12-05): a rep rejected for a joint fault with no recorded fault in that region counts this
 *  share of its time. The engine records a fault only when it peaked ≥ 15 % over its limit; one held just over the limit
 *  rejects the rep (> 10 % off-time for strict checks, ≥ 50 % for advisory ones) without a recorded error. */
export const REJECTED_FAULT_SHARE = 0.5

const strip = (k) => String(k ?? '').replace(/_(left|right|body)$/, '')

/** Region of an engine key: 'knee' | 'spine' | 'shoulder' | null (form-only) | undefined (unknown key). */
export function regionOfKey(key) {
  const k = String(key ?? '')
  if (k in INJURY_REGION_OF_KEY) return INJURY_REGION_OF_KEY[k]
  const b = strip(k)
  if (b in INJURY_REGION_OF_KEY) return INJURY_REGION_OF_KEY[b]
  if (b.startsWith('travel_')) return null
  return undefined
}

const isHigh = (exercise, key) => (SAFETY_KEYS[exercise] ?? []).includes(key) || (SAFETY_KEYS[exercise] ?? []).includes(strip(key))
export const levelOf = (score) => (score == null ? null : score <= I.LOW_THRESHOLD ? 'Low' : score <= I.HIGH_THRESHOLD ? 'Medium' : 'High')
const maxLevel = (a, b) => (a == null ? b : b == null ? a : LEVELS[Math.max(LEVELS.indexOf(a), LEVELS.indexOf(b))])
const r1 = (x) => Math.round(x * 10) / 10

/**
 * Region names mentioned in the profile's free-text injury history (DESIGN CHOICE: whole words only;
 * the text is never guessed beyond these words).
 */
const HISTORY_WORDS = {
  // English + Roman Urdu (ghutna knee, kamar back, gardan neck, kandha shoulder) with spelling variants;
  // never "qamar" (a common name)
  knee: /\b(knees?|acl|mcl|meniscus|patella|kneecap|gh?utn(a|aa|ay|e|ey|on|o|ein)?)\b/i,
  spine: /\b(back|spine|spinal|lumbar|disc|disk|sciatica|neck|kamm?a?r|g[ae]rd[ao]?n)\b/i,
  shoulder: /\b(shoulders?|rotator|elbows?|kh?andh(a|aa|ay|e|ey|on|o)?)\b/i,
}
export function historyRegions(text) {
  const t = String(text ?? '')
  return REGIONS.filter((r) => HISTORY_WORDS[r].test(t))
}

/** A1: is this check judged in the session's camera view? (No saved view = judged.) */
const judgedIn = (session, key) => {
  const views = CHECK_VIEWS[session?.exercise_type]?.[strip(key)]
  return !views || !session?.camera_view || views.includes(session.camera_view)
}

/**
 * A1 (2026-12-05): a rep's joint faults → [{ key (side stripped), region, d (ms | null = untimed), high, inferred }].
 *  - recorded errors with a region, from checks judged in the session's view;
 *  - a rep REJECTED for a joint fault (its reason has a region) with no recorded fault in that region: that fault,
 *    for REJECTED_FAULT_SHARE of the rep's time (safety weight when the reason is a safety check's).
 * Reps rejected as a different movement have none (not judged with this exercise's rules).
 */
export function repFaults(session, rep) {
  if (rep?.rejected_reason === 'different_movement') return []
  const ex = session?.exercise_type
  const ignored = INJURY_IGNORED_CHECKS[ex] ?? {}
  const out = []
  for (const e of rep?.errors ?? []) {
    const key = typeof e === 'string' ? e : e?.key
    const region = regionOfKey(key)
    if (!region || !judgedIn(session, key) || (ignored.checks ?? []).includes(strip(key))) continue
    const d = typeof e === 'object' && Number.isFinite(e.duration_ms) ? e.duration_ms : null
    out.push({ key: strip(key), region, d, high: isHigh(ex, key), inferred: false })
  }
  const reason = rep?.valid === false && !(ignored.reasons ?? []).includes(rep.rejected_reason) ? rep.rejected_reason : null
  const region = reason ? regionOfKey(reason) : null
  if (region && !out.some((f) => f.region === region)) {
    const d = Number.isFinite(rep.duration_ms) ? rep.duration_ms * REJECTED_FAULT_SHARE : null
    out.push({ key: strip(reason), region, d, high: (SAFETY_REASONS[ex] ?? []).includes(reason), inferred: true })
  }
  return out
}

/** A4 (2026-12-05): active time without the wrong-exercise episodes (ms): time spent on another movement wasn't judged
 *  with this exercise's rules, so it neither dilutes nor raises any region's score. */
export function effectiveActiveMs(session) {
  const mm = (session?.mismatch_episodes ?? []).reduce((a, e) => a + (Number.isFinite(e?.duration_ms) ? Math.max(0, e.duration_ms) : 0), 0)
  return Math.max(0, (session?.active_seconds ?? 0) * 1000 - mm)
}

/** One saved session → per-region times, flags and score. */
export function sessionScores(session, history = []) {
  const ta = effectiveActiveMs(session)
  const regions = Object.fromEntries(REGIONS.map((r) => [r, { t_error_ms: 0, t_high_ms: 0, flags: 0 }]))
  const flags = []
  const run = {}
  let untimed = 0
  ;(session.reps ?? []).forEach((rep, i) => {
    if (rep.rejected_reason === 'different_movement') return          // not the exercise at all
    const te = {}, th = {}
    const keys = new Set()
    for (const f of repFaults(session, rep)) {
      keys.add(f.key)
      if (f.d == null) { untimed += 1; continue }
      te[f.region] = (te[f.region] ?? 0) + f.d
      if (f.high) th[f.region] = (th[f.region] ?? 0) + f.d
    }
    const cap = Number.isFinite(rep.duration_ms) ? rep.duration_ms : Infinity
    for (const r of REGIONS) {
      regions[r].t_error_ms += Math.min(cap, te[r] ?? 0)
      regions[r].t_high_ms += Math.min(cap, th[r] ?? 0)
    }
    for (const k of Object.keys(run)) if (!keys.has(k)) run[k] = 0
    for (const k of keys) {
      run[k] = (run[k] ?? 0) + 1
      const region = regionOfKey(k)
      const need = history.includes(region) ? I.HISTORY_CONSECUTIVE_THRESHOLD : I.CONSECUTIVE_REPS_THRESHOLD
      if (run[k] === need) {                                          // once per streak
        regions[region].flags += 1
        flags.push({ region, key: k, rep_index: i })
      }
    }
  })
  for (const r of REGIONS) {
    const g = regions[r]
    g.score = ta > 0
      ? r1(Math.min(100, I.ERROR_TIME_WEIGHT * g.t_error_ms / ta + I.HIGH_TIME_WEIGHT * g.t_high_ms / ta + I.RISK_PER_FLAG * g.flags))
      : null
  }
  return { session_id: session.id ?? null, started_at: session.started_at, regions, flags, untimed_errors: untimed }
}

/**
 * The most frequent error per region: { key, exercise, reps, of, period } — "knee caved in on 9 of 30 squat
 * reps this week". Counted over the last 7 days ('week'); when the region had no error then, over the whole
 * window ('window'). Reps rejected as a different movement are left out (not the exercise).
 */
export function topErrors(scoredSessions, nowMs) {
  const count = (list) => {
    const hits = {}, totals = {}
    for (const s of list) {
      for (const rep of s.reps ?? []) {
        if (rep.rejected_reason === 'different_movement') continue
        totals[s.exercise_type] = (totals[s.exercise_type] ?? 0) + 1
        const keys = new Set(repFaults(s, rep).map((f) => f.key))
        for (const k of keys) {
          const id = `${regionOfKey(k)}|${k}|${s.exercise_type}`
          hits[id] = (hits[id] ?? 0) + 1
        }
      }
    }
    const out = {}
    for (const [id, n] of Object.entries(hits)) {
      const [region, key, exercise] = id.split('|')
      const cur = out[region]
      if (!cur || n > cur.reps || (n === cur.reps && id < `${region}|${cur.key}|${cur.exercise}`)) {
        out[region] = { key, exercise, reps: n, of: totals[exercise] }
      }
    }
    return out
  }
  const week = count(scoredSessions.filter((s) => nowMs - Date.parse(s.started_at) < 7 * DAY_MS))
  const all = count(scoredSessions)
  return Object.fromEntries(REGIONS.map((r) => [r, week[r] ? { ...week[r], period: 'week' } : all[r] ? { ...all[r], period: 'window' } : null]))
}

/** One saved session → its body check for the summary line: worst region, its level, its top error. */
export function sessionBodyCheck(record, history = []) {
  const j = sessionJoints(record, history)
  if (!j || !j.worst) return null
  return { region: j.worst.region, score: j.worst.score, level: j.worst.level, top: j.worst.top, joints: j.joints }
}

/**
 * Joint scope (2026-12-06): ONE session → "This session" per joint it loads (and covers), with the body map's own score
 * and thresholds (Low ≤ 30, Medium ≤ 60, High > 60). Used by the live panel (on the reps so far), the Session Summary
 * card and line, and the same numbers the body map shows for that session (latest_session). Wrong-exercise time and reps
 * never count (effectiveActiveMs / repFaults). → { joints: [{ region, score, level, top }], worst } | null
 */
export function sessionJoints(record, history = []) {
  if (!record || record.exercise_type === 'posture_analysis') return null
  const sc = sessionScores(record, history)
  const loaded = INJURY_EXERCISE_REGIONS[record.exercise_type] ?? []
  const flags = sc.flags.filter((f) => loaded.includes(f.region))
  if (!(effectiveActiveMs(record) > 0)) return { joints: [], worst: null, flags }   // no active time yet: flags only
  const top = topErrors([record], Date.parse(record.started_at ?? 0) || 0)
  const joints = loaded.filter((r) => covers(record, sc, r) && sc.regions[r].score != null)
    .map((r) => ({ region: r, score: sc.regions[r].score, level: levelOf(sc.regions[r].score), top: top[r] ?? null }))
  const worst = joints.reduce((a, j) => (a == null || j.score > a.score ? j : a), null)
  return { joints, worst, flags: flags.filter((f) => joints.some((j) => j.region === f.region)) }
}

/** A session the body check uses: not posture analysis, and ≥ TRACKER_MIN_ACTIVE_S active (without wrong-exercise time)
 *  OR a set that reached its target with ≥ TRACKER_SET_MIN_REPS valid reps (E2E 2026-12-06: the app calls it completed). */
export function eligible(s) {
  if (s?.exercise_type === 'posture_analysis') return false
  if (effectiveActiveMs(s) >= I.TRACKER_MIN_ACTIVE_S * 1000) return true
  const valid = s?.reps_valid ?? (s?.reps ?? []).filter((r) => r.valid).length
  return !!s?.target_reached && valid >= I.TRACKER_SET_MIN_REPS && effectiveActiveMs(s) > 0
}
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
function trendOf(newer, older) {
  if (newer == null || older == null) return null
  const d = r1(newer - older)
  return { dir: Math.abs(d) < I.TREND_STEADY_POINTS ? 'steady' : d > 0 ? 'worse' : 'better', change: d }
}
/** #5 (2026-12-07): where the overall level comes from — the highest form score at that level (null at Low).
 *  Simple Joint Health (2026-12-09): form only (= tracker.py overall_source). */
export function overallSource(regions, level) {
  if (level !== 'Medium' && level !== 'High') return null
  const form = REGIONS.filter((r) => regions[r].level === level && regions[r].level_source === 'tracker')
  if (!form.length) return null
  const r = form.reduce((a, x) => ((regions[x].score ?? 0) > (regions[a].score ?? 0) ? x : a), form[0])
  return { region: r, kind: 'form', score: regions[r].score }
}

/**
 * Camera views in which a region is CHECKED for an exercise (B3; DESIGN CHOICE derived from the specs: the views in
 * which all of the region's safety checks are judged — knee valgus only front-on). Not listed = every view.
 */
export const REGION_VIEWS = (() => {
  const out = {}
  for (const [ex, s] of Object.entries(MOVEMENT_SPECS)) {
    for (const r of REGIONS) {
      const checks = (s.stabilizers ?? []).filter((c) => c.safety && regionOfKey(c.id) === r)
      if (!checks.length) continue
      const all = s.views ?? ['front', 'diagonal', 'side']
      const views = all.filter((v) => checks.every((c) => !c.views || c.views.includes(v)))
      if (views.length < all.length) (out[ex] ??= {})[r] = views
    }
  }
  return out
})()

/** Is this region checked in this session's camera view? A session without a saved view counts as checked. */
export function checked(session, region) {
  const views = REGION_VIEWS[session?.exercise_type]?.[region]
  const view = session?.camera_view
  return !views || !view || views.includes(view)
}

/** The exercise LOADS this region (INJURY_EXERCISE_REGIONS). */
export const loads = (session, region) => (INJURY_EXERCISE_REGIONS[session?.exercise_type] ?? []).includes(region)

/** Bug fix (2026-12-02): a session only says something about a region it is checked in AND that its exercise loads, or
 *  where it actually recorded a form error (e.g. a curl's body swing → back). Never a region by default / list order. */
export const attempts = (session) => (session?.reps ?? []).filter((r) => r.rejected_reason !== 'different_movement').length
export function covers(session, scores, region) {
  // joint scope (2026-12-06): ONLY the joints the session's exercise loads (INJURY_EXERCISE_REGIONS) — a fault mapped to
  // another joint never counts there
  if (!loads(session, region)) return false
  // Joint Health #8 (2026-12-07): no attempt of the exercise (e.g. a wrong-exercise session) = no evidence of good form
  if (attempts(session) === 0) return false
  if (!checked(session, region)) return faultInView(session, region)
  return true
}

/** A1 (2026-12-05): a region not checked in this view (side-on squat: knee valgus is front-only) still counts when the
 *  session recorded a fault of that region from a check that IS judged in its view (heel lift, uneven knees). */
export function faultInView(session, region) {
  return (session?.reps ?? []).some((rep) => repFaults(session, rep).some((f) => f.region === region))
}

/** B6: the most recent eligible session's own body check (shown before a 14-day level exists) — only the regions that
 *  session covers; none covered → region null ("Not enough data yet"), never a fallback region. */
export function latestSession(scoredAll) {
  if (!scoredAll.length) return null
  const x = scoredAll[scoredAll.length - 1]
  const regions = {}
  for (const r of REGIONS) {
    const cov = covers(x.s, x.sc, r)
    const score = cov ? x.sc.regions[r].score : null
    regions[r] = { score, checked: checked(x.s, r), loads: loads(x.s, r), covered: cov, level: levelOf(score) }
  }
  const covered = REGIONS.filter((r) => regions[r].score != null)
  let worst = null
  for (const r of REGIONS) if (regions[r].score != null && (worst == null || regions[r].score > regions[worst].score)) worst = r
  const top = topErrors([x.s], Date.parse(x.s.started_at))
  return { session_id: x.sc.session_id, started_at: x.s.started_at, exercise: x.s.exercise_type ?? null, regions, region: worst, covered,
    level: worst ? regions[worst].level : null, top_error: worst && top[worst] ? { ...top[worst], period: null } : null }
}

/**
 * @param sessions  saved session details
 * @param o.now     ISO time "now" (window end); o.today = the user's local date (YYYY-MM-DD)
 * @param o.history regions in the user's injury history (o.today kept for the callers)
 */
/** Recency-weighted mean of [[ms, score]] as of refMs (7-day half-life); null when empty. */
function wmean(items, refMs) {
  if (!items.length) return null
  const ws = items.map(([t]) => 0.5 ** (((refMs - t) / DAY_MS) / I.RECENCY_HALF_LIFE_DAYS))
  return items.reduce((a, [, v], i) => a + ws[i] * v, 0) / ws.reduce((a, w) => a + w, 0)
}

/** The Start check-in reset in force for one joint (= tracker.reset_of): each answer whose level differs from the
 *  joint's score at that moment becomes the new starting point at the band start. → { at, feel, score, from_score } | null */
export function resetOf(regionItems, anchors, windowMs, nowMs) {
  let reset = null
  for (const a of [...anchors].sort((x, y) => Date.parse(x.at) - Date.parse(y.at))) {
    const at = Date.parse(a.at)
    if (!(nowMs - at >= 0 && nowMs - at < windowMs) || !(a.feel in I.BAND_START)) continue
    const lo = reset ? Date.parse(reset.at) : null
    const items = [...(reset ? [[lo, reset.score]] : []), ...regionItems.filter(([t]) => t <= at && (lo == null || t > lo))]
    const before = wmean(items, at)
    if (before == null) continue
    if (levelOf(before) !== a.feel) reset = { at: a.at, feel: a.feel, score: I.BAND_START[a.feel], from_score: r1(before) }
  }
  return reset
}

// eslint-disable-next-line no-unused-vars
export function buildInjurySummary(sessions = [], { now, today, history = [], resets = [] } = {}) {
  const nowMs = Date.parse(now)
  const inWindow = (s) => { const age = nowMs - Date.parse(s.started_at); return age >= 0 && age < I.TRACKER_WINDOW_DAYS * DAY_MS }
  const recentAll = sessions.filter(inWindow)
  const used = recentAll.filter(eligible).sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at))
  const scored = used.map((s) => ({ s, sc: sessionScores(s, history), w: 0.5 ** (((nowMs - Date.parse(s.started_at)) / DAY_MS) / I.RECENCY_HALF_LIFE_DAYS) }))
  // A2 (2026-12-05): a region's score, trend, flags and top error use only the sessions that COVER it (checked in their
  // view and loading it, or with a recorded fault there) — a curl no longer pulls the knee average down with a 0.
  // inView (A1) only decides the "not checked in this view" note.
  const counts = (x, r) => covers(x.s, x.sc, r)
  const inView = (x, r) => checked(x.s, r) || faultInView(x.s, r)
  const enough = scored.length >= I.TRACKER_MIN_SESSIONS
  const half = Math.floor(scored.length / 2)
  const older = scored.slice(0, half), newer = scored.slice(half)

  const regions = {}
  for (const r of REGIONS) {
    let score = null, trend = null, notChecked = null
    let counted = scored.filter((x) => counts(x, r))
    const reset = enough ? resetOf(counted.map((x) => [Date.parse(x.s.started_at), x.sc.regions[r].score]),
      resets.filter((a) => a.region === r), I.TRACKER_WINDOW_DAYS * DAY_MS, nowMs) : null
    if (reset) counted = counted.filter((x) => Date.parse(x.s.started_at) > Date.parse(reset.at))   // later sessions only
    if (enough && (counted.length || reset)) {
      score = r1(wmean([...(reset ? [[Date.parse(reset.at), reset.score]] : []),
        ...counted.map((x) => [Date.parse(x.s.started_at), x.sc.regions[r].score])], nowMs))
      trend = trendOf(mean(newer.filter((x) => counted.includes(x)).map((x) => x.sc.regions[r].score)),
        mean(older.filter((x) => counted.includes(x)).map((x) => x.sc.regions[r].score)))
    }
    const seen = scored.filter((x) => inView(x, r))
    if (enough && seen.length < scored.length) {
      const views = [...new Set(scored.filter((x) => !inView(x, r)).flatMap((x) => REGION_VIEWS[x.s.exercise_type]?.[r] ?? []))].sort()
      notChecked = { sessions: scored.length - seen.length, views, all: !seen.length }
    }
    const trackerLevel = levelOf(score)
    regions[r] = {
      score, tracker_level: trackerLevel, level: trackerLevel,
      covered: !!reset || counted.some((x) => covers(x.s, x.sc, r)),      // display only (bug fix 2026-12-02)
      level_source: trackerLevel ? 'tracker' : null,
      trend, flags: counted.reduce((a, x) => a + x.sc.regions[r].flags, 0),
      top_error: enough && counted.length ? topErrors(counted.map((x) => x.s), nowMs)[r] ?? null : null,
      not_checked: notChecked,
      // the newest session behind the score: the level (and a High pause) ends by itself when it leaves the window
      last_counted: enough ? (counted.length ? counted[counted.length - 1].s.started_at : reset?.at ?? null) : null,
      reset,                     // the Start check-in that reset the score ({ at, feel, score, from_score }) or null
    }
  }
  // the overall region comes only from regions the sessions covered (never list order among unused regions)
  const scoredR = REGIONS.filter((r) => regions[r].score != null && regions[r].covered)
  const worst = enough && scoredR.length ? scoredR.reduce((a, r) => (regions[r].score > regions[a].score ? r : a), scoredR[0]) : null
  const worstOf = (x) => { const v = REGIONS.filter((r) => counts(x, r)).map((r) => x.sc.regions[r].score); return v.length ? Math.max(...v) : null }
  const overallTrend = enough
    ? trendOf(mean(newer.map(worstOf).filter((v) => v != null)), mean(older.map(worstOf).filter((v) => v != null)))
    : null
  let level = worst ? levelOf(regions[worst].score) : null
  for (const r of REGIONS) level = maxLevel(level, regions[r].level)
  return {
    status: enough ? 'ok' : 'not_enough_data',
    window_days: I.TRACKER_WINDOW_DAYS,
    // round 2 #7 (2026-12-08): only sessions covering at least one joint; the rest (no attempt, #8) are counted apart
    sessions_used: scored.filter((x) => REGIONS.some((r) => counts(x, r))).length,
    sessions_no_joint: scored.filter((x) => !REGIONS.some((r) => counts(x, r))).length,
    sessions_skipped: recentAll.length - used.length,
    overall: { score: worst ? regions[worst].score : null, level, region: worst, trend: overallTrend, source: overallSource(regions, level) },
    regions,
    latest_session: latestSession(scored),
    flags: scored.flatMap((x) => x.sc.flags.filter((f) => counts(x, f.region)).map((f) => ({ region: f.region, key: f.key, session_id: x.sc.session_id, started_at: x.s.started_at }))),
    untimed_errors: scored.reduce((a, x) => a + x.sc.untimed_errors, 0),
  }
}
