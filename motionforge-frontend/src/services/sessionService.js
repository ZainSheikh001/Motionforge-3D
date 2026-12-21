/**
 * Saving and reading workout sessions. All network calls go through services/api.js.
 *
 *   saveSession(record)  outbox first, then POST /sessions/complete (idempotent), retried later
 *   flushOutbox()        on app load and on the browser's `online` event (initSessionSync)
 *   getPending()         records still waiting — shown as "syncing" in Recent Sessions / History
 *   getSessions(params) · getSession(id) · deleteSession(id)
 */
import { completeSession, getSessions as apiGetSessions, getSession as apiGetSession, deleteSession as apiDeleteSession, getChallengeBest, getSetProgress } from './api'
import useAthleteResultStore from '../store/athleteResultStore'
import { cachePersonalBest } from '../utils/athleteMetrics'
import { mergePendingProgress } from '../utils/setTracker'
import { sessionLocalDate } from '../utils/planCompletion'
import { localTimezone } from '../utils/sessionRecord'
import { localDateStr } from '../utils/workoutPlanGenerator'
import { createSessionOutbox } from './sessionOutbox'
import useAuthStore from '../store/authStore'
import useAnalyticsStore from '../store/analyticsStore'
import { SYNC } from '../utils/constants'
import { onSessionSynced, invalidateGamification } from './gamificationService'
import { bodyCheckChanged } from './injuryService'

const userKey = () => `${SYNC.OUTBOX_KEY}:${useAuthStore.getState().user?.id ?? 'anon'}`

export const outbox = createSessionOutbox({
  send: async (record) => (await completeSession(record)).data,
  storage: window.localStorage,
  storageKey: userKey,
  onSynced: (record, session) => {
    useAnalyticsStore.getState().invalidate()
    bodyCheckChanged()                     // joint scores may have crossed a band: the plan changes at once
    onSessionSynced(record, session)      // XP / level / badges from the save response
    // the server decided the 60-s challenge personal best: show it, and cache it for offline
    const ch = session?.athlete_metrics?.challenge
    if (record?.client_session_id && session?.athlete_metrics) useAthleteResultStore.getState().remember(record.client_session_id, session.athlete_metrics)
    if (ch) cachePersonalBest(window.localStorage, useAuthStore.getState().user?.id, record.exercise_type, ch.personal_best)
  },
})

let retryTimer = null
function scheduleRetry(attempt = 1) {
  window.clearTimeout(retryTimer)
  if (!navigator.onLine || !outbox.pending().some((x) => x.status === 'pending')) return
  const delay = Math.min(5 * 60_000, SYNC.RETRY_BASE_MS * 2 ** Math.min(attempt, 6))
  retryTimer = window.setTimeout(async () => {
    const left = await outbox.flush()
    if (left) scheduleRetry(attempt + 1)
  }, delay)
}

/** Save the session record. Resolves once queued + one send attempt — never loses the record. */
export async function saveSession(record) {
  useAnalyticsStore.getState().invalidate()       // the outbox copy shows up at once
  const res = await outbox.save(record)
  if (!res.synced) scheduleRetry()
  return res
}

export async function flushOutbox() {
  const left = await outbox.flush()
  if (left) scheduleRetry()
  return left
}

export const getPending = () => outbox.pending()
export const subscribePending = (fn) => outbox.subscribe(fn)

export const getSessions = async (params) => (await apiGetSessions(params)).data
export const getSession = async (id) => (await apiGetSession(id)).data
/**
 * Today's set progress for an exercise + source + target: the backend's answer (saved sessions,
 * same on every device) plus records still waiting in this device's outbox. Offline: the
 * outbox alone. → { next_set, sets_done, done, group_id, offline }
 */
export async function loadSetProgress({ exercise, source, target }) {
  const tz = localTimezone()
  let server = null, offline = false
  try {
    server = (await getSetProgress({ exercise, source, sets: target.sets, reps: target.reps, tz })).data
  } catch { offline = true }
  const today = server?.date ?? localDateStr()
  const pending = outbox.pending().map((x) => x.record)
  return { ...mergePendingProgress(server, pending, { exercise, source, target, today, localDate: (r) => sessionLocalDate(r.started_at, r.timezone) }), offline }
}

/** The server's personal best for the 60-s challenge (also refreshes the offline cache). */
export async function loadChallengeBest(exercise) {
  const best = (await getChallengeBest(exercise)).data?.personal_best ?? null
  cachePersonalBest(window.localStorage, useAuthStore.getState().user?.id, exercise, best)
  return best
}
export async function deleteSession(id) {
  await apiDeleteSession(id)
  useAnalyticsStore.getState().invalidate()
  bodyCheckChanged()
  invalidateGamification()                  // its XP was revoked on the server
}

/** The record the summary page shows right after End Workout (also kept in the outbox). */
export function setLastRecord(record) {
  try { localStorage.setItem(SYNC.LAST_RECORD_KEY, JSON.stringify(record)) } catch { /* quota */ }
}
export function getLastRecord() {
  try { return JSON.parse(localStorage.getItem(SYNC.LAST_RECORD_KEY) || 'null') } catch { return null }
}

let started = false
/** Call once at app start: flush now and whenever the connection comes back. */
export function initSessionSync() {
  if (started) return
  started = true
  window.addEventListener('online', () => { flushOutbox() })
  if (navigator.onLine) flushOutbox()
}
