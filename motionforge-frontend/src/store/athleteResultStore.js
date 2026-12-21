import { create } from 'zustand'

/** The server's athlete_metrics per synced session (client_session_id → metrics), from the save
 *  response — the summary shows the server-decided personal best as soon as the session syncs. */
const useAthleteResultStore = create((set) => ({
  results: {},
  remember: (clientSessionId, metrics) => set((s) => ({ results: { ...s.results, [clientSessionId]: metrics } })),
}))

export const useServerAthleteMetrics = (clientSessionId) =>
  useAthleteResultStore((s) => (clientSessionId ? s.results[clientSessionId] ?? null : null))

export default useAthleteResultStore
