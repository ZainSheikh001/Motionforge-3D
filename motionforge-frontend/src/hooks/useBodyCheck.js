import { useCallback, useEffect, useState } from 'react'
import { loadBodyCheck, onBodyCheckChanged } from '../services/injuryService'
import { isEnabled } from '../utils/features'

/** The 14-day body check (loading / error / data). Does nothing while the `injury` flag is off. Reloads by itself when a
 *  session is saved or deleted (injuryService.bodyCheckChanged): a score crossing a band changes the plan at once. */
export default function useBodyCheck() {
  const on = isEnabled('injury')
  const [state, setState] = useState({ loading: on, error: false, data: null })
  const [n, setN] = useState(0)
  useEffect(() => {
    if (!on) return undefined
    let alive = true
    loadBodyCheck({ force: n > 0 })
      .then((data) => alive && setState({ loading: false, error: false, data }))
      .catch(() => alive && setState({ loading: false, error: true, data: null }))
    return () => { alive = false }
  }, [on, n])
  const reload = useCallback(() => { setState((s) => ({ ...s, loading: true, error: false })); setN((x) => x + 1) }, [])
  // a background refresh keeps the current data on screen (no spinner flash)
  useEffect(() => (on ? onBodyCheckChanged(() => setN((x) => x + 1)) : undefined), [on])
  return { ...state, reload, enabled: on }
}
