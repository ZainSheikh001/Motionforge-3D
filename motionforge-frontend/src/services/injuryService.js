/** Body check data (injury module, behind the `injury` flag). The summary is computed on the backend from saved sessions
 *  (app/injury; form scores only since 2026-12-09); this fetches it (60 s cache), keeps the last one ON THE DEVICE (pause state offline),
 *  and sends check-ins through an OFFLINE OUTBOX (C3): written to localStorage first, sent when online, retried on
 *  app load and on `online`; never twice at once. */
import { getInjuryConsent, getInjurySummary, giveInjuryConsent, savePainCheckin } from './api'
import { localTimezone } from '../utils/sessionRecord'
import { addToOutbox, outboxKey, readOutbox, rejectedCheckinText, removeFromOutbox } from '../utils/injuryOutbox'
import { INJURY_RISK_REPORT } from '../utils/constants'
import { toast } from '../store/toastStore'

const TTL_MS = 60 * 1000
let cache = null        // { at, data }
let flushing = null

const uid = () => {
  try { return JSON.parse(localStorage.getItem('motionforge_user') || 'null')?.id ?? 'anon' } catch { return 'anon' }
}
const deviceKey = () => `mf_body_check:${uid()}`

/** The last body check seen on this device (pause state included), or null. */
export function cachedBodyCheck() {
  try { return JSON.parse(localStorage.getItem(deviceKey()) || 'null') } catch { return null }
}

let inFlight = null      // E2E 2026-12-06: components mounting together share ONE request (was 2–3 per page)
export async function loadBodyCheck({ force = false } = {}) {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return cache.data
  if (!force && inFlight) return inFlight
  const req = fetchBodyCheck()
  if (!force) inFlight = req.finally(() => { inFlight = null })
  return req
}

async function fetchBodyCheck() {
  try {
    const { data } = await getInjurySummary(localTimezone())
    cache = { at: Date.now(), data }
    try { localStorage.setItem(deviceKey(), JSON.stringify(data)) } catch { /* storage unavailable */ }
    return data
  } catch (e) {
    const local = cachedBodyCheck()
    if (local) return { ...local, offline: true }             // offline: the device's last body check
    throw e
  }
}

export function clearBodyCheck() { cache = null }

// Simple Joint Health (2026-12-09): a saved session can move a joint's score across a band → Today's Workout, My Plan
// and Workout Setup reload the body check at once (useBodyCheck listens), no page reload or manual step.
const STALE = 'mf:body-check-stale'
export function bodyCheckChanged() {
  cache = null
  inFlight = null
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(STALE))
}
export function onBodyCheckChanged(fn) {
  if (typeof window === 'undefined') return () => {}
  window.addEventListener(STALE, fn)
  return () => window.removeEventListener(STALE, fn)
}

/** Pending check-ins of this user (shown as "will sync"). */
export const pendingCheckins = () => readOutbox(localStorage, outboxKey(uid()))

/** Send what's waiting; each entry leaves the outbox only once the server has it. */
export function flushCheckins() {
  if (flushing) return flushing
  flushing = (async () => {
    const key = outboxKey(uid())
    let sent = 0
    for (const e of readOutbox(localStorage, key)) {
      try {
        await savePainCheckin(e.body, e.tz)
        removeFromOutbox(localStorage, key, e.id)
        sent += 1
      } catch (err) {
        if (err?.response && err.response.status < 500 && err.response.status !== 409) {   // rejected for good: say so, never silently
          removeFromOutbox(localStorage, key, e.id)
          toast({ kind: 'error', title: "A check-in wasn't saved",
                  text: rejectedCheckinText(e.body, err.response.data?.detail, INJURY_RISK_REPORT.REGION_LABELS) })
        } else break                                            // offline / server down / no consent yet: keep, retry later
      }
    }
    // a sent answer can reset a joint's score (another band) → Today's Workout, My Plan and Setup reload at once
    if (sent) bodyCheckChanged()
    return { sent }
  })().finally(() => { flushing = null })
  return flushing
}

/** The Start check-in, one entry per joint ({ region, feel: 'Low' | 'Medium' | 'High' }); written to the outbox first,
 *  then sent. Resolves { queued, sent }. */
export async function saveCheckins(entries) {
  const key = outboxKey(uid())
  const tz = localTimezone()
  const today = new Date().toLocaleDateString('en-CA')
  for (const body of entries) addToOutbox(localStorage, key, { body: { local_date: today, ...body }, tz })
  const { sent } = await flushCheckins()
  return { queued: entries.length, sent }
}

/** On app load and when the connection comes back. */
export function initCheckinSync() {
  flushCheckins().catch(() => {})
  if (typeof window !== 'undefined') window.addEventListener('online', () => flushCheckins().catch(() => {}))
}

// ── consent (D1): asked once before the first check-in ──
const consentKey = () => `mf_injury_consent:${uid()}`
export function consentGivenLocally() {
  try { return !!localStorage.getItem(consentKey()) } catch { return false }
}
export async function loadConsent() {
  const { data } = await getInjuryConsent()
  if (data?.given) { try { localStorage.setItem(consentKey(), data.at) } catch { /* storage unavailable */ } }
  return data
}
export async function giveConsent() {
  const { data } = await giveInjuryConsent()
  try { localStorage.setItem(consentKey(), data.at) } catch { /* storage unavailable */ }
  return data
}
