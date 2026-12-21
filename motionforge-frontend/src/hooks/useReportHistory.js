import { useCallback, useEffect, useState } from 'react'
import { weeklyReports, weeklyReportWeek, monthlyReport } from '../services/journeyService'

/** Weekly report history (4-week months) + the monthly report. sel = null (the latest week = the live report) |
 *  { kind: 'week', start } | { kind: 'month', n }. The latest week is never fetched here: the page shows the live
 *  report (useWeeklyReport), which is the only one that can be answered. */
export default function useReportHistory() {
  const [index, setIndex] = useState(null)
  const [sel, setSel] = useState(null)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    weeklyReports().then(setIndex).catch(() => setIndex(null))
  }, [])

  const latestStart = index?.weeks?.find((w) => w.n === index.latest)?.start ?? null
  const isLatest = !sel || (sel.kind === 'week' && sel.start === latestStart)

  const fetchSel = useCallback((s) => {
    setLoading(true); setError(null); setData(null)
    const p = s.kind === 'month' ? monthlyReport(s.n) : weeklyReportWeek(s.start)
    return p.then(setData)
      .catch((e) => setError(e?.response ? 'This report could not be loaded.' : 'This report needs a connection.'))
      .finally(() => setLoading(false))
  }, [])

  const select = useCallback((s) => {
    setSel(s)
    if (s.kind === 'week' && s.start === latestStart) { setData(null); setError(null); return }
    fetchSel(s)
  }, [fetchSel, latestStart])

  const retry = useCallback(() => sel && fetchSel(sel), [fetchSel, sel])
  const shown = sel ?? (latestStart ? { kind: 'week', start: latestStart } : null)
  const label = (() => {
    const w = shown?.kind === 'week' ? index?.weeks?.find((x) => x.start === shown.start) : null
    return w ? `Month ${w.month} · Week ${w.week}${w.n === index.latest ? ' · latest' : ''}` : null
  })()
  return { index, sel: shown, select, isLatest, data, loading, error, retry, label }
}
