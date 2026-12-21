import { useState, useMemo } from 'react'
import { Trophy, TrendingUp, Target, Activity, Clock, Repeat2, CheckCircle, Circle, AlertTriangle } from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  getWeekCompletionStats,
  trainingDaysOf,
  getDayStatus,
  getDateForWeekdayIdx,
  getSimulatedDay,
} from '../../utils/workoutPlanGenerator'
import { usePlanCompletion } from '../../hooks/usePlanCompletion'
import useProfileStore from '../../store/profileStore'
import {
  ResponsiveContainer, LineChart, Line, BarChart, Bar,
  XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts'
import Card from '../../components/ui/Card'
import ProgressBar from '../../components/ui/ProgressBar'
import { Skeleton, EmptyAnalytics, LoadError } from '../../components/ui/DataStates'
import { useAnalytics } from '../../hooks/useAnalytics'
import { loadProgress, loadExercises, loadOverview, loadCalories } from '../../services/analyticsService'
import CaloriesCard from '../../components/analytics/CaloriesCard'
import { exerciseMeta } from '../../utils/sessionDisplay'
import { SectionLabel, Tabs } from '../../components/ui/Kit'
import { CHART, AXIS, GRID, TOOLTIP_CLASS } from '../../theme/chartTheme'
import { usePreferences } from '../../services/preferencesService'
import { showModeUi } from '../../utils/nutrition/onboardingFlow'

const TABS = ['Day', 'Week', 'Month']

const PERIOD = { Day: 'day', Week: 'week', Month: 'month' }
const TAB_TEXT = {
  Day:   { sessionLabel: 'Sessions Today',      best: 'Best Session', none: 'today' },
  Week:  { sessionLabel: 'Sessions This Week',  best: 'Best Day',     none: 'this week' },
  Month: { sessionLabel: 'Sessions This Month', best: 'Best Week',    none: 'this month' },
}
const DAY_NAMES = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' }
const bestLabel = (tab, b) => (tab === 'Week' ? DAY_NAMES[b.label] ?? b.label : tab === 'Month' ? `Week ${b.label.slice(1)}` : `${b.label} session`)

const DarkTooltip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null
  return (
    <div className={TOOLTIP_CLASS}>
      <p className="text-mf-muted text-xs mb-1">{label}</p>
      <p className="text-white font-semibold">
        {payload[0].value ?? '—'}{payload[0].value == null ? '' : payload[0].name === 'accuracy' ? '%' : ' sessions'}
      </p>
    </div>
  )
}

const StatCard = ({ icon: Icon, label, value, sub, loading }) => (
  <Card hover>
    <div className="w-11 h-11 rounded-full bg-mf-lime/10 border border-mf-lime/25 flex items-center justify-center mb-5">
      <Icon size={18} className="text-mf-lime" />
    </div>
    {loading ? <Skeleton className="h-10 w-20 mb-3" /> : <p className="mf-display text-white text-5xl mb-2">{value}</p>}
    <p className="text-mf-muted text-[11px] font-semibold uppercase tracking-wider mb-1">{label}</p>
    {!loading && <p className="text-xs text-mf-muted">{sub}</p>}
  </Card>
)

const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** Built only from real saved sessions of this week (hooks/usePlanCompletion). */
const PlanAdherenceCard = () => {
  const mode   = useProfileStore((s) => s.profile?.preferred_mode) ?? 'gym'
  const { map, prefs } = usePlanCompletion(mode)
  const stats  = useMemo(() => getWeekCompletionStats(trainingDaysOf(prefs).length, map), [prefs, map])
  const today  = getSimulatedDay()

  const dots = DAYS_SHORT.map((day, idx) => {
    const dateStr  = getDateForWeekdayIdx(idx)
    const exKeys   = Object.keys(map[dateStr] ?? {})
    const status   = getDayStatus(dateStr, exKeys, map)
    return { day, status, isToday: idx === today }
  })

  const totalDone = stats.full + stats.partial
  const pct       = Math.round((stats.full / stats.target) * 100)

  return (
    <Card className="mb-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="mf-display text-white text-3xl">This Week's Plan Adherence</h3>
          <p className="text-mf-muted text-xs mt-1">Full completions vs your weekly target</p>
        </div>
        <Link to="/workout-plan" className="text-xs font-semibold uppercase tracking-wider text-mf-lime hover:underline">View Plan</Link>
      </div>

      {/* Counts row */}
      <div className="flex items-center gap-6 mb-4">
        <div className="text-center">
          <p className="mf-display text-white text-5xl">
            {stats.full}<span className="text-mf-muted text-2xl">/{stats.target}</span>
          </p>
          <p className="text-mf-muted text-xs mt-0.5">Full days</p>
        </div>
        {stats.partial > 0 && (
          <div className="text-center">
            <p className="mf-display text-white text-4xl">{stats.partial}</p>
            <p className="text-mf-muted text-xs mt-0.5">Partial</p>
          </div>
        )}
        <div className="flex-1">
          <div className="flex justify-between text-xs text-mf-muted mb-1.5">
            <span>{pct}% full completion</span>
            <span>{stats.target - totalDone} remaining</span>
          </div>
          {/* Stacked bar: lime (full) + white (partial) */}
          <div className="h-2 bg-white/[0.08] rounded-full overflow-hidden flex">
            <div className="mf-fill h-full bg-mf-lime transition-all duration-500" style={{ width: `${(stats.full / stats.target) * 100}%` }} />
            <div className="mf-fill h-full bg-white/60 transition-all duration-500" style={{ width: `${(stats.partial / stats.target) * 100}%` }} />
          </div>
          <div className="flex gap-3 mt-2">
            <span className="text-xs text-mf-lime flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-mf-lime inline-block" />Full</span>
            <span className="text-xs text-white/80 flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-white/60 inline-block" />Partial</span>
          </div>
        </div>
      </div>

      {/* Day dots */}
      <div className="flex gap-2">
        {dots.map(({ day, status, isToday }) => (
          <div key={day} className="flex-1 flex flex-col items-center gap-1.5">
            <span className={['text-xs', isToday ? 'text-mf-lime font-semibold' : 'text-mf-muted'].join(' ')}>
              {day}
            </span>
            {status === 'full'
              ? <CheckCircle  size={18} className="text-mf-lime" />
              : status === 'partial'
                ? <AlertTriangle size={16} className="text-white/80" />
                : <Circle       size={18} className={isToday ? 'text-mf-lime/60' : 'text-white/15'} />
            }
          </div>
        ))}
      </div>
    </Card>
  )
}

const MODE_FILTERS = [['all', 'All'], ['gym', 'Gym'], ['athlete', 'Athlete']]

const PerformanceDashboardPage = () => {
  const [activeTab, setActiveTab] = useState('Week')
  const period = PERIOD[activeTab]
  const t = TAB_TEXT[activeTab]
  // Mode filter: All / Gym / Athlete (undefined = all modes)
  const [modeFilter, setModeFilter] = useState('all')
  const { nutrition_enabled: nutritionOn } = usePreferences()   // Workout + Nutrition: no Mode filter, all workouts
  const modeParam = !showModeUi(nutritionOn) || modeFilter === 'all' ? undefined : modeFilter
  const progress = useAnalytics((opts) => loadProgress(period, opts, modeParam), [period, modeParam])
  const exercises = useAnalytics((opts) => loadExercises(period, opts, modeParam), [period, modeParam])
  const calories = useAnalytics((opts) => loadCalories(period, opts, modeParam), [period, modeParam])   // SRS FE-2
  // SRS D: each exercise's calories for the period, from the SAME response as the chart (so they add up to its total)
  const exKcal = (exercise) => (calories.data?.period === period ? calories.data.by_exercise?.[exercise]?.kcal ?? null : null)
  const p = progress.data?.period === period ? progress.data : null
  const ex = exercises.data?.period === period ? exercises.data.exercises : null
  const buckets = p?.buckets ?? []
  const totals = p?.totals
  const best = p?.best_bucket
  const loading = progress.loading && !p
  const retry = () => { progress.retry(); exercises.retry() }
  const overview = useAnalytics((opts) => loadOverview(opts, modeParam), [modeParam])
  const isNew = overview.data && overview.data.total_sessions === 0

  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto pb-16">

        <div className="pt-8 pb-6 md:pt-10 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-5">
          <div>
            <SectionLabel>Analytics</SectionLabel>
            <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl">Performance Analytics</h1>
            <p className="text-mf-muted mt-3">Track your progress over time</p>
          </div>
          <Tabs items={TABS.map((x) => ({ value: x, label: x }))} value={activeTab} onChange={setActiveTab} className="self-start sm:self-auto" />
        </div>

        {showModeUi(nutritionOn) && (
          <div className="flex items-center gap-3 mb-6" data-testid="mode-filter">
            <span className="text-[11px] font-semibold text-mf-muted uppercase tracking-[0.16em]">Mode</span>
            <Tabs size="sm" items={MODE_FILTERS.map(([value, label]) => ({ value, label }))} value={modeFilter} onChange={setModeFilter} />
          </div>
        )}

        <PlanAdherenceCard />

        {(progress.error || exercises.error) && <LoadError onRetry={retry} />}
        {isNew && <div className="mb-6"><EmptyAnalytics /></div>}

        <div className="mf-stagger grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          <StatCard icon={Activity} label={t.sessionLabel} loading={loading} value={totals?.sessions ?? 0} sub="completed sessions" />
          <StatCard icon={Target} label="Accuracy" loading={loading}
            value={totals?.accuracy != null ? `${totals.accuracy}%` : '—'} sub="over every attempted rep" />
          <StatCard icon={Repeat2} label="Valid Reps" loading={loading} value={totals?.valid_reps ?? 0} sub="counted reps" />
          <StatCard icon={Clock} label="Active Minutes" loading={loading} value={totals?.active_minutes ?? 0} sub="body in frame, not paused" />
        </div>

        <div className="grid lg:grid-cols-5 gap-6 mb-6">
          <Card className="lg:col-span-3">
            <h3 className="mf-display text-white text-3xl mb-5">Accuracy Over Time</h3>
            {loading ? <Skeleton className="h-[220px] w-full" /> : (
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={buckets}>
                <CartesianGrid {...GRID} />
                <XAxis dataKey="label" {...AXIS} />
                <YAxis {...AXIS} domain={[0, 100]} />
                <Tooltip content={<DarkTooltip />} cursor={{ stroke: 'rgba(255,255,255,0.12)' }} />
                <Line type="monotone" dataKey="accuracy" name="accuracy"
                  stroke={CHART.main} strokeWidth={2.5} connectNulls
                  dot={{ fill: CHART.main, r: 4, strokeWidth: 0 }} activeDot={{ r: 6, fill: CHART.main, stroke: '#000', strokeWidth: 2 }} />
              </LineChart>
            </ResponsiveContainer>
            )}
            {!loading && !totals?.sessions && <p className="text-mf-muted text-xs mt-2">No completed sessions {t.none} yet.</p>}
          </Card>

          <Card className="lg:col-span-2">
            <h3 className="mf-display text-white text-3xl mb-5">{t.sessionLabel}</h3>
            {loading ? <Skeleton className="h-[220px] w-full" /> : (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={buckets}>
                <CartesianGrid {...GRID} />
                <XAxis dataKey="label" {...AXIS} />
                <YAxis {...AXIS} allowDecimals={false} />
                <Tooltip content={<DarkTooltip />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                <Bar dataKey="sessions" name="sessions" fill={CHART.main} radius={[8, 8, 0, 0]} maxBarSize={36} />
              </BarChart>
            </ResponsiveContainer>
            )}
          </Card>
        </div>

        <CaloriesCard data={calories.data?.period === period ? calories.data : null} loading={calories.loading} error={calories.error} none={t.none} />

        <div className="grid lg:grid-cols-2 gap-6">
          <Card>
            <h3 className="mf-display text-white text-3xl mb-5">Exercise Breakdown</h3>
            <div className="space-y-4">
              {!ex && [0, 1, 2].map((i) => <Skeleton key={i} className="h-8 w-full" />)}
              {ex?.length === 0 && <p className="text-mf-muted text-sm">No exercises completed {t.none}.</p>}
              {ex?.map(({ exercise_type, accuracy, sessions }) => (
                <div key={exercise_type}>
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-white text-sm font-medium">{exerciseMeta(exercise_type).name}
                      {exKcal(exercise_type) != null && <span className="text-white/80 text-xs ml-1" data-testid={`ex-kcal-${exercise_type}`}> · ≈ {exKcal(exercise_type)} kcal</span>}
                      <span className="text-mf-muted text-xs ml-2">{sessions} {sessions === 1 ? 'session' : 'sessions'}</span></span>
                    <span className="mf-display text-white text-xl">{accuracy != null ? `${accuracy}%` : '—'}</span>
                  </div>
                  <ProgressBar
                    percentage={accuracy ?? 0}
                    color={accuracy >= 90 ? 'bg-mf-lime' : accuracy >= 80 ? 'bg-mf-lime/70' : 'bg-white/60'}
                    height="h-2"
                  />
                </div>
              ))}
            </div>
          </Card>

          <Card className="flex flex-col justify-center">
            <div className="text-center py-2">
              <div className="w-14 h-14 bg-mf-lime text-black rounded-full flex items-center justify-center mx-auto mb-4">
                <TrendingUp size={24} />
              </div>
              <p className="text-[11px] font-semibold text-mf-lime uppercase tracking-[0.18em] mb-2">{t.best}</p>
              {loading ? <Skeleton className="h-10 w-40 mx-auto" /> : best ? (
                <>
                  <p className="mf-display text-white text-6xl mb-1">{bestLabel(activeTab, best)}</p>
                  <p className="text-mf-lime font-semibold text-lg mb-5">{best.accuracy}% avg accuracy</p>
                  <div className="grid grid-cols-3 gap-3 text-center mb-4">
                    {[['Sessions', best.sessions], ['Valid Reps', best.valid_reps], ['Active Min', best.active_minutes]].map(([label, val]) => (
                      <div key={label} className="bg-white/[0.04] border border-white/[0.08] rounded-2xl p-3">
                        <p className="text-[11px] text-mf-muted uppercase tracking-wider mb-1">{label}</p>
                        <p className="mf-display text-white text-3xl">{val}</p>
                      </div>
                    ))}
                  </div>
                  <p className="text-sm text-white/80 flex items-center justify-center gap-1.5"><Trophy size={14} className="text-mf-lime" /> Highest accuracy {t.none}</p>
                </>
              ) : (
                <p className="text-mf-muted text-sm py-6">Finish a workout {t.none} to see your best here.</p>
              )}
            </div>
          </Card>
        </div>
      </main>
    </div>
  )
}

export default PerformanceDashboardPage
