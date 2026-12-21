/**
 * Saved-session reads for the Injury Risk and AI Coach pages (read-only; no workout data is
 * sent). Uses the existing API only: GET /sessions (summaries) and GET /sessions/{id} (reps,
 * errors, rejection reasons).
 */
import { getSessions, getSession } from './api'
import { INJURY_RISK_REPORT as R } from '../utils/constants'

/** Session details of the last `days` days with ≥ MIN_ACTIVE_S active (newest first). */
export async function loadRecentSessionDetails(days = R.WINDOW_DAYS) {
  const from = new Date(Date.now() - days * 24 * 3600 * 1000).toISOString()
  const { data } = await getSessions({ from, limit: Math.min(100, R.MAX_SESSIONS) })
  const items = (data?.items ?? []).filter((s) => (s.active_seconds ?? 0) >= R.MIN_ACTIVE_S && s.exercise_type !== 'posture_analysis')
  const details = await Promise.all(items.map((s) => getSession(s.id).then((r) => r.data).catch(() => null)))
  return details.filter(Boolean)
}

/** The latest session summaries (newest first). */
export async function loadLatestSessions(limit = 20) {
  const { data } = await getSessions({ limit })
  return data?.items ?? []
}

/** One saved session with its reps. */
export async function loadSessionDetail(id) {
  const { data } = await getSession(id)
  return data
}
