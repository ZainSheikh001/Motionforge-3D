import { create } from 'zustand'
import { GAMIFICATION } from '../utils/constants'

/**
 * Gamification cache — one entry per endpoint + params, fresh for GAMIFICATION.CACHE_TTL_MS.
 * Cleared when a session is saved (synced) or deleted, so level / XP / badges update at once.
 * Also keeps each session's `gamification_events` (from the save response) by
 * client_session_id, so the summary can show what that workout earned — even after a reload.
 *
 * Pure factory (storage injected) so it can be tested in Node.
 */
export function createGamificationStore(storage = globalThis.localStorage, { retryDelays = GAMIFICATION.RETRY_DELAYS_MS, log = console } = {}) {
  const readEvents = () => {
    try { return JSON.parse(storage?.getItem(GAMIFICATION.EVENTS_KEY) || '{}') } catch { return {} }
  }
  return create((set, get) => ({
    entries: {},            // key → { data, error, loading, at, promise }
    version: 0,             // bumps on invalidate — pages refetch when it changes
    events: readEvents(),   // client_session_id → gamification_events

    async load(key, fetcher, { force = false } = {}) {
      const e = get().entries[key]
      if (!force && e?.data && Date.now() - e.at < GAMIFICATION.CACHE_TTL_MS) return e.data
      if (e?.promise) return e.promise
      // up to 1 + retryDelays.length tries with backoff; every failure is logged (never swallowed)
      const attempt = async () => {
        for (let i = 0; ; i++) {
          try {
            return await fetcher()
          } catch (err) {
            log?.warn?.(`[gamification] ${key} failed (try ${i + 1}/${retryDelays.length + 1}):`, err?.message ?? err)
            if (i >= retryDelays.length) throw err
            await new Promise((r) => setTimeout(r, retryDelays[i]))
          }
        }
      }
      const promise = attempt()
        .then((res) => {
          const data = res?.data ?? res
          set((s) => ({ entries: { ...s.entries, [key]: { data, error: null, loading: false, at: Date.now() } } }))
          return data
        })
        .catch((error) => {
          set((s) => ({ entries: { ...s.entries, [key]: { ...s.entries[key], error, loading: false, promise: null } } }))
          throw error
        })
      set((s) => ({ entries: { ...s.entries, [key]: { ...(s.entries[key] ?? {}), loading: true, error: null, promise } } }))
      return promise
    },

    invalidate() {
      set((s) => ({ entries: {}, version: s.version + 1 }))
    },

    /** Remember what a synced session earned (newest GAMIFICATION.EVENTS_KEEP kept). */
    recordEvents(clientSessionId, events) {
      if (!clientSessionId || !events) return
      const next = { ...get().events, [clientSessionId]: { ...events, at: Date.now() } }
      const keep = Object.entries(next).sort((a, b) => (b[1].at ?? 0) - (a[1].at ?? 0)).slice(0, GAMIFICATION.EVENTS_KEEP)
      const events_ = Object.fromEntries(keep)
      try { storage?.setItem(GAMIFICATION.EVENTS_KEY, JSON.stringify(events_)) } catch { /* quota */ }
      set({ events: events_ })
    },
  }))
}

/** A session record reached the backend: remember what it earned and drop the cache, so
 *  level / XP / badges / challenges / rankings refetch. Returns the session's events. */
export function applySessionSynced(storeApi, record, session) {
  const events = session?.gamification_events ?? null
  if (record?.client_session_id && events) storeApi.getState().recordEvents(record.client_session_id, events)
  storeApi.getState().invalidate()
  return events
}

const useGamificationStore = createGamificationStore(typeof window !== 'undefined' ? window.localStorage : undefined)

export default useGamificationStore
