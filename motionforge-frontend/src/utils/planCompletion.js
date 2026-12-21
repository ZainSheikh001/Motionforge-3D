/**
 * Plan completion built ONLY from real saved sessions (15 Oct: Plan Adherence showed Sunday and
 * Monday as "partial" from leftover simulated-day / manual entries). Pure — no storage, no React.
 *
 * Input rows are session summaries (GET /sessions items, or outbox records as list rows):
 *   { client_session_id, exercise_type, started_at, timezone, status, reps_valid, accuracy_avg,
 *     duration_seconds }
 * A row counts when its status is 'completed'. Its day is its LOCAL date in its own recorded
 * timezone (Asia/Karachi for a session done in Pakistan), and it counts toward that weekday's
 * planned exercises (planRotation for the mode / goal — both modes, every selectable exercise).
 */
import { getTodayScheduleFromLocalPlan, mergeCompletionEntry } from './workoutPlanGenerator'
import { parseTime } from './sessionDisplay'
import { movedTo, swapOf, withMoved } from './injuryLoadRules'

/** "YYYY-MM-DD" of an instant in an IANA timezone (falls back to the browser's zone). */
export function sessionLocalDate(startedAt, timeZone) {
  const d = parseTime(startedAt)
  if (!d || Number.isNaN(d.getTime())) return null
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: timeZone || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
  } catch {
    return new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
  }
}

/** Weekday (0 = Sun) of a "YYYY-MM-DD" date. */
const weekdayOf = (dateStr) => new Date(`${dateStr}T12:00:00Z`).getUTCDay()

/**
 * @param rows      session summaries (server + outbox)
 * @param mode      'gym' | 'athlete'
 * @param prefs     { fitness_level, workout_goal, days_per_week }
 * @param weekDates the current week's dates, Sun … Sat ("YYYY-MM-DD")
 * @param since     ISO instant: ignore sessions before it (the plan week started then)
 * @param notes     injury load-rule notes on this device (injuryLoadRules.readLoadNotes): a "safer version" session
 *                  counts for the exercise it replaced; an exercise moved to a day is planned that day (B2, 2026-12-05)
 * @returns { "YYYY-MM-DD": { exerciseKey: entry } } — only days of this week with real sessions
 */
export function buildCompletionMap(rows, { mode, prefs, weekDates, since = null, notes = null }) {
  const map = {}
  if (!prefs || !weekDates?.length) return map
  const inWeek = new Set(weekDates)
  const sinceT = since ? parseTime(since)?.getTime() : null
  const seen = new Set()
  const sorted = [...rows].sort((a, b) => (parseTime(a.started_at) ?? 0) - (parseTime(b.started_at) ?? 0))
  for (const r of sorted) {
    if (r.status !== 'completed') continue
    // custom sets and the 60-s challenge never count toward the plan
    if (r.source === 'custom' || r.source === 'challenge') continue
    const key = r.client_session_id ?? r.id
    if (key && seen.has(key)) continue             // a synced record and its outbox copy
    if (key) seen.add(key)
    if (sinceT != null && parseTime(r.started_at)?.getTime() < sinceT) continue
    const date = sessionLocalDate(r.started_at, r.timezone)
    if (!date || !inWeek.has(date)) continue
    const schedule = withMoved(getTodayScheduleFromLocalPlan(mode, prefs, weekdayOf(date)), movedTo(notes, date))
    const ex = swapOf(notes, r.group_id)?.from ?? r.exercise_type
    const prev = map[date]?.[ex] ?? null
    const entry = mergeCompletionEntry(prev, {
      client_session_id: key, exerciseType: ex, repCount: r.reps_valid ?? 0,
      accuracy: r.accuracy_avg ?? null, durationMs: (r.duration_seconds ?? 0) * 1000, completed: true,
      targetReached: r.target_reached === true, setNumber: r.set_number ?? null, setsTotal: r.target?.sets ?? null,
    }, schedule)
    if (entry) (map[date] ??= {})[ex] = entry
  }
  return map
}
