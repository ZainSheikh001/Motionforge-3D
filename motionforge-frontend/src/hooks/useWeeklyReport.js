import { useCallback, useEffect, useState } from 'react'
import { weeklyReport, decideWeeklyReport, cachedWeeklyReport } from '../services/journeyService'
import { toast } from '../store/toastStore'

/** The weekly report: loading / error / retry, and the user's answer (accept | keep | got_it). */
export default function useWeeklyReport() {
  const [report, setReport] = useState(() => cachedWeeklyReport())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(null)

  const fetchReport = useCallback(() => weeklyReport()
    .then((r) => { setReport(r); setError(null) })
    .catch((e) => setError(!e?.response ? 'Your weekly report needs a connection.'
      : e.response.status === 404 ? 'The weekly report isn’t available on this server yet.' : 'Your weekly report could not be loaded.'))
    .finally(() => setLoading(false)), [])
  const load = useCallback(() => { setLoading(true); setError(null); return fetchReport() }, [fetchReport])

  useEffect(() => { fetchReport() }, [fetchReport])

  const answer = useCallback(async (action) => {
    setBusy(action)
    try {
      const r = await decideWeeklyReport(action)
      setReport(r)
      toast({ title: action === 'accept' ? 'Plan updated from today' : action === 'keep' ? 'You kept your plan' : 'Noted' })
    } catch (e) {
      toast({ kind: 'error', title: 'Could not save your answer', text: e?.response?.data?.detail || 'Check your connection and try again.' })
    } finally { setBusy(null) }
  }, [])

  return { report, loading, error, busy, retry: load, answer }
}
