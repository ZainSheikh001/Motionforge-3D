import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import ErrorBoundary from '../../components/ui/ErrorBoundary'
import { WeeklyReportView, MonthlyReportView, ReportPicker } from '../../components/coach/WeeklyReport'
import useWeeklyReport from '../../hooks/useWeeklyReport'
import useReportHistory from '../../hooks/useReportHistory'

const noop = () => {}

/** The full weekly report (2026-12-09): last Mon–Sun day by day, the verdict and ONE suggestion; every earlier week
 *  (read-only) and the monthly report (4-week months) through the picker. */
export default function WeeklyReportPage() {
  const state = useWeeklyReport()
  const h = useReportHistory()
  const past = { report: h.data, loading: h.loading, error: h.error, busy: null, retry: h.retry, answer: noop }
  return (
    <div className="max-w-5xl mx-auto px-4 py-6 space-y-4">
      <Link to="/workout-plan" className="inline-flex items-center gap-1 text-xs text-mf-muted hover:text-white mf-focus"><ArrowLeft size={14} /> My Plan</Link>
      {state.report?.kind === 'report' && <ReportPicker index={h.index} sel={h.sel} onSelect={h.select} />}
      <ErrorBoundary name="weekly-report" message="Your weekly report could not be shown.">
        {h.sel?.kind === 'month' ? <MonthlyReportView m={h.data} loading={h.loading} error={h.error} retry={h.retry} />
          : h.isLatest ? <WeeklyReportView state={state} label={h.label} />
            : <WeeklyReportView state={past} label={h.label} />}
      </ErrorBoundary>
    </div>
  )
}
