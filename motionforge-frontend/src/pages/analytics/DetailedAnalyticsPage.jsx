import { useState } from 'react'
import { TrendingUp, TrendingDown, Minus } from 'lucide-react'
import {
  ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts'
import Card from '../../components/ui/Card'
import Badge from '../../components/ui/Badge'
import { Skeleton, EmptyAnalytics, LoadError } from '../../components/ui/DataStates'
import { useAnalytics } from '../../hooks/useAnalytics'
import { loadErrors, loadExercises, loadKeyMetrics } from '../../services/analyticsService'
import { exerciseMeta } from '../../utils/sessionDisplay'
import { SectionLabel, Tabs } from '../../components/ui/Kit'
import { CHART, AXIS, TOOLTIP_CLASS } from '../../theme/chartTheme'

const PERIODS = [['week', 'Week'], ['month', 'Month'], [null, 'All time']]

const DarkTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null
  const sides = payload[0].payload.sides ?? {}
  return (
    <div className={TOOLTIP_CLASS}>
      <p className="text-mf-muted text-xs mb-1">{label}</p>
      <p className="text-white font-semibold">{payload[0].value} occurrences</p>
      {(sides.left || sides.right) && (
        <p className="text-mf-muted text-xs mt-0.5">left {sides.left ?? 0} · right {sides.right ?? 0}{sides.body ? ` · both ${sides.body}` : ''}</p>
      )}
    </div>
  )
}

const shortWeek = (iso) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '')

const TrendCell = ({ trend }) => {
  if (trend === 'improving') return <span className="flex items-center gap-1 text-mf-lime text-xs font-semibold"><TrendingUp size={13} /> Improving</span>
  if (trend === 'declining') return <span className="flex items-center gap-1 text-mf-danger text-xs font-semibold"><TrendingDown size={13} /> Declining</span>
  if (trend === 'steady') return <span className="flex items-center gap-1 text-white/80 text-xs font-semibold"><Minus size={13} /> Steady</span>
  return <span className="text-mf-muted text-xs">Needs 2+ weeks</span>
}

const PillGroup = ({ value, options, onChange }) => (
  <Tabs size="sm" items={options.map(([v, label]) => ({ value: v, label }))} value={value} onChange={onChange} />
)

const DetailedAnalyticsPage = () => {
  const [period, setPeriod] = useState('month')
  const [exercise, setExercise] = useState('')
  const errors = useAnalytics((o) => loadErrors(period, exercise || null, o), [period, exercise])
  const exercises = useAnalytics((o) => loadExercises(period, o), [period])
  const allExercises = useAnalytics((o) => loadExercises(null, o), [])
  const keyMetrics = useAnalytics((o) => loadKeyMetrics(8, o), [])

  const errorRows = errors.data?.errors ?? []
  const exCards = exercises.data?.exercises ?? []
  const done = allExercises.data?.exercises ?? []
  const km = keyMetrics.data?.exercises ?? []
  const anyError = errors.error || exercises.error || keyMetrics.error
  const isNew = allExercises.data && done.length === 0
  const retry = () => { errors.retry(); exercises.retry(); allExercises.retry(); keyMetrics.retry() }

  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto pb-16">

        <div className="pt-8 pb-6 md:pt-10 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-5">
          <div>
            <SectionLabel>Analytics</SectionLabel>
            <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl">Detailed Analytics</h1>
            <p className="text-mf-muted mt-3">Deep dive into your form and errors</p>
          </div>
          <PillGroup value={period} options={PERIODS} onChange={setPeriod} />
        </div>

        {anyError && <LoadError onRetry={retry} />}
        {isNew && <div className="mb-6"><EmptyAnalytics /></div>}

        {/* Error frequency */}
        <Card className="mb-6">
          <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
            <h3 className="mf-display text-white text-3xl">Most Common Errors</h3>
            <select aria-label="Filter errors by exercise" value={exercise} onChange={(e) => setExercise(e.target.value)}
              className="h-9 bg-white/[0.05] border border-white/10 rounded-full px-4 text-xs text-white focus:outline-none focus:border-mf-lime focus:ring-4 focus:ring-mf-lime/20 [&>option]:bg-mf-surface">
              <option value="">All exercises</option>
              {done.map((e) => <option key={e.exercise_type} value={e.exercise_type}>{exerciseMeta(e.exercise_type).name}</option>)}
            </select>
          </div>
          {errors.loading && !errors.data ? <Skeleton className="h-[240px] w-full" /> : (
            <>
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={errorRows} layout="vertical">
                  <CartesianGrid stroke={CHART.grid} horizontal={false} />
                  <XAxis type="number" {...AXIS} allowDecimals={false} />
                  <YAxis type="category" dataKey="label" {...AXIS}
                    tick={{ ...AXIS.tick, fill: CHART.secondary }} width={130} />
                  <Tooltip content={<DarkTooltip />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                  <Bar dataKey="count" fill={CHART.main} radius={[0, 8, 8, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
              {errorRows.length === 0 && <p className="text-mf-muted text-xs mt-2">No form errors recorded for this selection.</p>}
            </>
          )}
        </Card>

        {/* Key metric progress (the exercise's range-of-motion value at the turnaround) */}
        <Card className="mb-6">
          <h3 className="mf-display text-white text-3xl mb-1">Joint Angle Progress</h3>
          <p className="text-mf-muted text-xs mb-5">Weekly median of each rep's depth / range measure, last 8 weeks</p>
          {keyMetrics.loading && !keyMetrics.data ? <Skeleton className="h-32 w-full" /> : km.length === 0 ? (
            <p className="text-mf-muted text-sm">No reps with a range measure yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-sm">
                <thead>
                  <tr className="border-b border-white/[0.08]">
                    {['Exercise', 'Measure', 'First week', 'Middle', 'Latest week', 'Trend'].map((h) => (
                      <th key={h} className="text-left text-mf-muted text-[11px] font-semibold uppercase tracking-wider pb-3 pr-6">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {km.map((r) => (
                    <tr key={r.exercise_type}>
                      <td className="py-3.5 pr-6 text-white font-medium">{exerciseMeta(r.exercise_type).name}</td>
                      <td className="py-3.5 pr-6 text-mf-muted text-xs">{r.label} <span className="text-white/40">({r.better} is better)</span></td>
                      <td className="py-3.5 pr-6 text-white/70">{r.first.median}{r.unit}<span className="block text-[10px] text-white/40">{shortWeek(r.first.week_start)}</span></td>
                      <td className="py-3.5 pr-6 text-white/70">{r.middle ? <>{r.middle.median}{r.unit}<span className="block text-[10px] text-white/40">{shortWeek(r.middle.week_start)}</span></> : '—'}</td>
                      <td className="py-3.5 pr-6 text-mf-lime font-semibold">{r.latest.median}{r.unit}<span className="block text-[10px] text-white/40 font-normal">{shortWeek(r.latest.week_start)}</span></td>
                      <td className="py-3.5"><TrendCell trend={r.trend} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        {/* Per exercise */}
        <div>
          <h3 className="mf-display text-white text-4xl mb-5">Per Exercise Detail</h3>
          {exercises.loading && !exercises.data ? (
            <div className="grid sm:grid-cols-2 gap-4"><Skeleton className="h-40" /><Skeleton className="h-40" /></div>
          ) : exCards.length === 0 ? (
            <Card className="text-center py-8"><p className="text-mf-muted text-sm">No completed sessions in this period.</p></Card>
          ) : (
            <div className="mf-stagger grid sm:grid-cols-2 gap-4">
              {exCards.map((e) => {
                const m = exerciseMeta(e.exercise_type)
                return (
                  <Card key={e.exercise_type} hover>
                    <div className="flex items-center justify-between mb-3">
                      <div className="w-11 h-11 rounded-full flex items-center justify-center mf-display text-2xl bg-mf-lime text-black">
                        {m.name[0]}
                      </div>
                      {e.accuracy != null && (
                        <Badge variant={e.accuracy >= 90 ? 'lime' : e.accuracy >= 75 ? 'success' : 'warning'}>{e.accuracy}% avg</Badge>
                      )}
                    </div>
                    <h4 className="mf-display text-white text-3xl mb-4">{m.name}</h4>
                    <div className="space-y-2 text-sm">
                      <div className="flex justify-between"><span className="text-mf-muted">Sessions</span><span className="text-white">{e.sessions}</span></div>
                      <div className="flex justify-between"><span className="text-mf-muted">Valid Reps</span><span className="text-white">{e.total_valid_reps}</span></div>
                      <div className="flex justify-between">
                        <span className="text-mf-muted">Most Common Error</span>
                        <span className="text-white text-xs">{e.top_error ? `${e.top_error.label} (${e.top_error.count}×)` : 'None'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-mf-muted">Best Session</span>
                        <span className="text-mf-lime font-semibold">{e.best_session_accuracy != null ? `${e.best_session_accuracy}%` : '—'}</span>
                      </div>
                      {e.trend != null && (
                        <div className="flex justify-between">
                          <span className="text-mf-muted">vs previous {period}</span>
                          <span className={e.trend >= 0 ? 'text-mf-lime font-semibold' : 'text-mf-danger font-semibold'}>{e.trend >= 0 ? '+' : ''}{e.trend}%</span>
                        </div>
                      )}
                    </div>
                  </Card>
                )
              })}
            </div>
          )}
        </div>
      </main>
    </div>
  )
}

export default DetailedAnalyticsPage
