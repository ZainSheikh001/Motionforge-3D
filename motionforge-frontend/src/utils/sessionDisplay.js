/**
 * Display helpers for session lists and analytics (no React): exercise meta from the catalog,
 * relative times, outbox items as list rows.
 */
import { EXERCISE_META, EXERCISE_DISPLAY, VISIBLE_EXERCISES } from './exerciseCatalog'
import { isCompleted } from './sessionRecord'

const META = EXERCISE_META

/** { key, name, color, bg, icon } — the 7 exercises (+ posture analysis) only. */
export function exerciseMeta(key) {
  const m = META[key]
  return {
    key,
    name: EXERCISE_DISPLAY[key] ?? m?.name ?? key,
    color: m?.color ?? 'text-slate-300',
    bg: m?.bg ?? 'bg-slate-800/50',
    icon: m?.icon ?? 'dumbbell',
  }
}

export const SELECTABLE_EXERCISES = VISIBLE_EXERCISES

export const accuracyVariant = (acc) => (acc == null ? 'info' : acc >= 90 ? 'success' : acc >= 75 ? 'info' : acc >= 60 ? 'warning' : 'danger')

const DAY = 86_400_000

/** A server / record timestamp as a Date. The API sends ISO 8601 with 'Z'; a value without an
 *  offset (older data) is UTC too — never read as local time (that showed "5 h ago" in PKT). */
export function parseTime(v) {
  if (v == null || v === '') return null
  if (v instanceof Date) return v
  const s = String(v)
  return new Date(/([zZ]|[+-]\d\d:?\d\d)$/.test(s) || !s.includes('T') ? s : `${s}Z`)
}
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

/** "Just now", "2 min ago", "3 h ago", "Yesterday", "4 days ago", then a date — local time. */
export function relativeTime(iso, now = new Date()) {
  if (!iso) return ''
  const t = parseTime(iso)
  const diff = now - t
  if (diff < 60_000) return 'Just now'
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)} min ago`
  if (sameDay(t, now)) return `${Math.round(diff / 3_600_000)} h ago`
  if (sameDay(t, new Date(now - DAY))) return 'Yesterday'
  if (diff < 7 * DAY) return `${Math.max(2, Math.round(diff / DAY))} days ago`
  return t.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: t.getFullYear() === now.getFullYear() ? undefined : 'numeric' })
}

/** "Today, 10:30", "Yesterday, 18:00", "12 Oct, 09:15" — local time. */
export function sessionDate(iso, now = new Date()) {
  if (!iso) return ''
  const t = parseTime(iso)
  const time = t.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  if (sameDay(t, now)) return `Today, ${time}`
  if (sameDay(t, new Date(now - DAY))) return `Yesterday, ${time}`
  return `${t.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${time}`
}

export function formatDuration(seconds) {
  if (seconds == null) return '—'
  if (seconds < 60) return `${Math.round(seconds)} s`
  return `${Math.round(seconds / 60)} min`
}

/** Short text for a session that didn't count (null for completed). */
export const OUTCOME_SHORT = {
  needs_work: 'no reps counted', wrong_exercise: 'different movement', no_movement: 'no workout seen', too_short: 'too short',
}
export const outcomeText = (row) => (row.status === 'incomplete' ? OUTCOME_SHORT[row.outcome] ?? 'incomplete' : null)

/** An outbox item as a session list row (same fields as GET /sessions items). */
export function pendingToRow(item) {
  const r = item.record
  return {
    id: null,
    client_session_id: r.client_session_id,
    exercise_type: r.exercise_type,
    mode: r.mode,
    athlete_metrics: r.athlete_metrics ?? null,
    target: r.target ?? null,
    source: r.source ?? null,
    set_number: r.set_number ?? null,
    target_reached: r.target_reached ?? null,
    group_id: r.group_id ?? null,
    status: isCompleted(r) ? 'completed' : 'incomplete',
    started_at: r.started_at,
    ended_at: r.ended_at,
    timezone: r.timezone,
    duration_seconds: r.duration_seconds,
    active_seconds: r.active_seconds,
    reps_valid: r.reps_valid,
    reps_rejected: r.reps_rejected,
    accuracy_avg: r.accuracy_avg,
    camera_view: r.camera_view,
    outcome: r.outcome ?? null,
    sync: item.status === 'failed' ? 'failed' : 'pending',
  }
}

/** Server rows + outbox rows, newest first, no duplicates (a synced record wins). */
export function mergeSessions(serverRows = [], pendingItems = [], limit = Infinity) {
  const seen = new Set(serverRows.map((r) => r.client_session_id).filter(Boolean))
  const rows = [...serverRows, ...pendingItems.filter((p) => !seen.has(p.client_session_id)).map(pendingToRow)]
  return rows.sort((a, b) => parseTime(b.started_at) - parseTime(a.started_at)).slice(0, limit)
}
