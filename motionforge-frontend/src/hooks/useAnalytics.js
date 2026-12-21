import { useEffect, useState, useSyncExternalStore } from 'react'
import useAnalyticsStore from '../store/analyticsStore'
import { getPending, subscribePending } from '../services/sessionService'

/**
 * Load an analytics result with loading / error / retry, refetching whenever the cache is
 * invalidated (a session saved or deleted).
 *   const { data, loading, error, retry } = useAnalytics(() => loadProgress(period), [period])
 */
export function useAnalytics(loader, deps = []) {
  const version = useAnalyticsStore((s) => s.version)
  const [nonce, setNonce] = useState(0)
  const reqKey = JSON.stringify([version, nonce, ...deps])
  const [state, setState] = useState({ key: null, data: null, error: null })
  useEffect(() => {
    let alive = true
    loader({ force: nonce > 0 })
      .then((data) => { if (alive) setState({ key: reqKey, data, error: null }) })
      .catch((error) => { if (alive) setState((s) => ({ key: reqKey, data: s.data, error })) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reqKey])
  return { data: state.data, error: state.error, loading: state.key !== reqKey, retry: () => setNonce((n) => n + 1) }
}

/** Session records still waiting in the outbox (re-renders when it changes). */
export function usePendingSessions() {
  return useSyncExternalStore(subscribePendingStable, getPendingSnapshot)
}

let snapshot = null
let snapshotJson = ''
function getPendingSnapshot() {
  const list = getPending()
  const json = JSON.stringify(list.map((x) => [x.client_session_id, x.status, x.attempts]))
  if (json !== snapshotJson) { snapshotJson = json; snapshot = list }
  return snapshot ?? (snapshot = list)
}
function subscribePendingStable(cb) { return subscribePending(cb) }
