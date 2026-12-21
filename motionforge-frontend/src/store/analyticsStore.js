import { create } from 'zustand'
import { SYNC } from '../utils/constants'

/**
 * Analytics cache: one entry per endpoint + params, fresh for ANALYTICS_TTL_MS. Cleared when a
 * session is saved or deleted, so the Dashboard shows the new workout straight away.
 *
 *   const { data, error, loading } = useAnalyticsStore((s) => s.entries[key] ?? {})
 *   useAnalyticsStore.getState().load(key, () => getAnalyticsOverview({ tz }))
 */
const useAnalyticsStore = create((set, get) => ({
  entries: {},     // key → { data, error, loading, at }
  version: 0,      // bumps on invalidate — pages refetch when it changes

  async load(key, fetcher, { force = false } = {}) {
    const e = get().entries[key]
    if (!force && e?.data && Date.now() - e.at < SYNC.ANALYTICS_TTL_MS) return e.data
    if (e?.promise) return e.promise
    const promise = fetcher()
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
}))

export default useAnalyticsStore
