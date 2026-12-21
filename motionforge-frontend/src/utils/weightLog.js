/**
 * Weigh-ins (weekly report, 2026-12-09) — pure. Tests: tests/weightLog.test.mjs
 */
import { WEIGHT_LOG } from './constants'

/** A valid weight (25–350 kg) rounded to 0.1, else null. */
export function parseKg(v) {
  const n = Number(String(v ?? '').replace(',', '.'))
  if (!Number.isFinite(n) || n < WEIGHT_LOG.MIN_KG || n > WEIGHT_LOG.MAX_KG) return null
  return Math.round(n * 10) / 10
}

/** The last logged weight BEFORE `today` ("YYYY-MM-DD"), from logs sorted by date: { date, kg } | null. */
export function lastBefore(logs, today) {
  const prev = (logs ?? []).filter((w) => w.date < today)
  return prev.length ? prev[prev.length - 1] : null
}

/** "Is this right?" — more than 2 kg away from the last log (the day before or earlier). */
export function needsConfirm(kg, last) {
  return last != null && kg != null && Math.abs(kg - Number(last.kg)) > WEIGHT_LOG.CONFIRM_JUMP_KG
}

/** The Mon / Wed / Fri morning reminder: a weigh-in day, before noon, nothing logged today yet. */
export function showReminder(now, loggedToday) {
  return !loggedToday && WEIGHT_LOG.WEIGH_IN_DAYS.includes(now.getDay()) && now.getHours() < WEIGHT_LOG.MORNING_END_HOUR
}
