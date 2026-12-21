import { useEffect, useState } from 'react'
import useGamificationStore from '../store/gamificationStore'

/**
 * Load gamification data with loading / error / retry, refetching whenever the cache is
 * invalidated (a session saved or deleted, leaderboard visibility changed).
 *   const { data, loading, error, retry } = useGamification(() => loadGamification(), [])
 */
export function useGamification(loader, deps = []) {
  const version = useGamificationStore((s) => s.version)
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

/** gamification_events remembered for one session (null until it has synced). */
export const useSessionEvents = (clientSessionId) => useGamificationStore((s) => (clientSessionId ? s.events[clientSessionId] ?? null : null))
