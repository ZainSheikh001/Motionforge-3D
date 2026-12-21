/**
 * Injury Risk page — a pure summary of the faults in the user's SAVED sessions (GET /sessions/{id}:
 * reps[].errors, reps[].rejected_reason). Read-only: it never touches the workout engine, and only
 * scores / errors / rep data are used (no video, no landmarks).
 *
 *   buildInjuryReport(sessions, nowMs) → { empty, sessionsUsed, reps, regions, overall }
 *
 * Rules (INJURY_RISK_REPORT in constants.js): sessions of the last 14 days with ≥ 20 s active;
 * per region the reps with a fault there, their share of rep attempts, a level from the share
 * (Low / Medium / High), the most frequent fault and the trend (last 7 days vs the 7 before).
 * Overall = the worst region. No sessions or no reps → empty (never invented numbers).
 */
import { ERROR_LABELS, INJURY_RISK_REPORT as R } from './constants'

const DAY_MS = 24 * 3600 * 1000
const LEVEL_RANK = { Low: 0, Medium: 1, High: 2 }

/** Stored key without its side suffix: 'heel_lift_left' → 'heel_lift', 'range_body' → 'range'. */
export const baseFaultKey = (key) => String(key ?? '').replace(/_(left|right|body)$/, '')

/** Body region of a stored error / rejection key, or null (no injury meaning). */
export const faultRegion = (key) => R.REGION_OF_KEY[baseFaultKey(key)] ?? null

/** Plain words for a fault key. */
export function faultLabel(key) {
  const b = baseFaultKey(key)
  return ERROR_LABELS[b] ?? R.EXTRA_LABELS[b] ?? b.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
}

/** The fault keys of one saved rep (error keys + rejection reason), deduplicated. */
export function repFaults(rep) {
  const keys = new Set()
  for (const e of rep?.errors ?? rep?.errors_detected ?? []) {
    const k = typeof e === 'string' ? e : e?.key
    if (k) keys.add(baseFaultKey(k))
  }
  if (rep?.rejected_reason) keys.add(baseFaultKey(rep.rejected_reason))
  return [...keys]
}

/** Level from a share of reps and the number of faulty reps. */
export function riskLevelFor(share, count) {
  if (!(count >= R.MIN_FAULT_REPS)) return 'Low'
  if (share >= R.HIGH_SHARE) return 'High'
  if (share >= R.MEDIUM_SHARE) return 'Medium'
  return 'Low'
}

/** Trend from two shares (null = no reps in that period). */
export function trendFor(current, previous) {
  if (current == null || previous == null) return { dir: 'none', current, previous }
  const d = current - previous
  return { dir: d >= R.TREND_DELTA ? 'worse' : d <= -R.TREND_DELTA ? 'better' : 'same', current, previous }
}

const eligible = (s) => (s?.active_seconds ?? 0) >= R.MIN_ACTIVE_S && s?.exercise_type !== 'posture_analysis'

function tally(sessions) {
  let reps = 0
  const regions = Object.fromEntries(R.REGIONS.map((r) => [r, { count: 0, faults: {} }]))
  for (const s of sessions) {
    for (const rep of s.reps ?? []) {
      const keys = repFaults(rep)
      if (keys.includes('different_movement')) continue      // not the exercise at all
      reps += 1
      const hit = new Set()
      for (const k of keys) {
        const region = faultRegion(k)
        if (!region) continue
        hit.add(region)
        regions[region].faults[k] = (regions[region].faults[k] ?? 0) + 1
      }
      for (const region of hit) regions[region].count += 1
    }
  }
  return { reps, regions }
}

/**
 * @param sessions saved session details ({ started_at, active_seconds, exercise_type, reps })
 * @param nowMs    "now" (ms) — the window ends here
 */
export function buildInjuryReport(sessions = [], nowMs = Date.now()) {
  const t = (s) => Date.parse(s.started_at)
  const inWindow = (s, fromDays, toDays) => {
    const age = nowMs - t(s)
    return Number.isFinite(age) && age >= toDays * DAY_MS && age < fromDays * DAY_MS
  }
  const used = (sessions ?? []).filter((s) => eligible(s) && inWindow(s, R.WINDOW_DAYS, 0))
  const all = tally(used)
  const recent = tally(used.filter((s) => inWindow(s, R.TREND_DAYS, 0)))
  const before = tally(used.filter((s) => inWindow(s, R.WINDOW_DAYS, R.TREND_DAYS)))
  if (!used.length || !all.reps) return { empty: true, sessionsUsed: used.length, reps: all.reps, regions: null, overall: null }

  const share = (tl, r) => (tl.reps ? tl.regions[r].count / tl.reps : null)
  const regions = {}
  for (const r of R.REGIONS) {
    const g = all.regions[r]
    const sh = g.count / all.reps
    const top = Object.entries(g.faults).sort((a, b) => b[1] - a[1])[0]
    regions[r] = {
      region: r, label: R.REGION_LABELS[r], count: g.count, share: sh, level: riskLevelFor(sh, g.count),
      topFault: top ? { key: top[0], label: faultLabel(top[0]), count: top[1] } : null,
      trend: trendFor(share(recent, r), share(before, r)),
    }
  }
  const worst = R.REGIONS.map((r) => regions[r])
    .sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level] || b.share - a.share)[0]
  return { empty: false, sessionsUsed: used.length, reps: all.reps, regions,
    overall: { level: worst.level, region: worst.region, share: worst.share } }
}
