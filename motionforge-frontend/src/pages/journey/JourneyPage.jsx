import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Scale, Flame, CloudOff, Info } from 'lucide-react'
import {
  ResponsiveContainer, ComposedChart, BarChart, Bar, Line, Scatter, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
} from 'recharts'
import { SectionLabel, Tabs, Modal } from '../../components/ui/Kit'
import Button from '../../components/ui/Button'
import { Skeleton } from '../../components/ui/DataStates'
import { CHART, AXIS, GRID, TOOLTIP_CLASS } from '../../theme/chartTheme'
import LogWeightCard from '../../components/weight/LogWeightCard'
import { loadJourney, onJourneyChanged } from '../../services/journeyService'
import { ESTIMATE_NOTE } from '../../components/nutrition/TargetsCard'
import useNutritionPrefs from '../../hooks/useNutritionPrefs'
import { weekSentence } from '../../utils/nutrition/targetDisplay'
import { MET_RANGE, DEFAULT_WEIGHT_KG } from '../../utils/calories'

const RANGES = [{ value: 4, label: '4 weeks' }, { value: 12, label: '12 weeks' }, { value: 52, label: 'All (1 year)' }]
const short = (d) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
const sign = (x, unit = '') => (x > 0 ? `+${x}${unit}` : x < 0 ? `−${Math.abs(x)}${unit}` : `0${unit}`)

const Tip = ({ active, payload, label, rows }) => {
  if (!active || !payload?.length) return null
  const p = payload[0].payload
  return (
    <div className={TOOLTIP_CLASS}>
      <p className="text-mf-muted text-xs mb-1">{short(label ?? p.date)}</p>
      {rows(p).map(([k, v]) => <p key={k}><span className="text-mf-muted">{k}: </span>{v}</p>)}
    </div>
  )
}

/** Journey: weight trend, calories eaten vs the daily target, workout calories (separately), weekly trend. */
const JourneyPage = () => {
  const [weeks, setWeeks] = useState(4)
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)
  const [method, setMethod] = useState(false)
  const { hideCalories } = useNutritionPrefs()

  const refresh = useCallback(() => {
    loadJourney(weeks).then((d) => { setData(d); setError(false) }).catch(() => setError(true))
  }, [weeks])
  useEffect(() => { refresh() }, [refresh])
  useEffect(() => onJourneyChanged(refresh), [refresh])

  const t = data?.targets
  const days = data?.days ?? []
  const loggedDays = days.filter((d) => d.kcal != null)
  const burnDays = days.filter((d) => d.workout_kcal != null)
  // a real time axis: logs a week apart sit a week apart
  const weightsInRange = (data?.weights ?? []).filter((w) => !days.length || w.date >= days[0].date)
    .map((w) => ({ ...w, t: new Date(`${w.date}T12:00:00`).getTime() }))
  const shortT = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-5xl mx-auto pb-16">
        <div className="pt-8 pb-5 md:pt-10 flex flex-wrap items-end justify-between gap-4">
          <div>
            <SectionLabel>Nutrition</SectionLabel>
            <h1 className="mf-display text-white text-5xl sm:text-6xl mt-2">Journey</h1>
          </div>
          <Tabs items={RANGES} value={weeks} onChange={setWeeks} size="sm" />
        </div>
        {data?.offline && <p className="text-xs text-mf-muted flex items-center gap-1 mb-3"><CloudOff size={13} /> offline: your last synced Journey + this device's weights</p>}
        {error && <div className="glass rounded-3xl p-5 text-sm text-mf-muted mb-6">Journey needs a connection the first time. <button type="button" onClick={refresh} className="text-mf-lime underline">Retry</button></div>}

        {/* weekly report (2026-12-09): the shared "Log today's weight" card (the 2 kg check, the weigh-in reminder) */}
        <LogWeightCard />

        {/* weight */}
        <section className="glass rounded-3xl p-5 sm:p-6 mb-6" aria-label="Weight" data-testid="journey-weight">
          <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
            <div>
              <p className="text-white font-semibold flex items-center gap-2"><Scale size={16} className="text-mf-lime" /> Weight</p>
              <p className="text-xs text-mf-muted mt-1">Dots: your logs · line: 7-day average{data?.weight_rate_pct != null && <> · trend {sign(data.weight_rate_pct, ' %')} of body weight a week</>}</p>
            </div>
          </div>
          {!data ? <Skeleton className="h-56" /> : weightsInRange.length === 0 ? (
            <p className="text-sm text-mf-muted py-10 text-center">Log your weight to see the trend.</p>
          ) : (
            <div className="h-56" role="img" aria-label={`Weight: ${weightsInRange.length} logs, latest ${weightsInRange.at(-1)?.kg} kg`}>
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: 160 }}>
                <ComposedChart data={weightsInRange} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
                  <CartesianGrid {...GRID} />
                  <XAxis dataKey="t" type="number" scale="time" domain={['dataMin', 'dataMax']} tickFormatter={shortT} {...AXIS} minTickGap={24} />
                  <YAxis domain={['dataMin - 1', 'dataMax + 1']} allowDecimals={false} {...AXIS} width={44} />
                  <Tooltip cursor={{ stroke: 'rgba(255,255,255,0.2)' }} content={<Tip rows={(p) => [['Logged', `${p.kg} kg${p.syncing ? ' (syncing)' : ''}`], ...(p.avg7 != null ? [['7-day average', `${p.avg7} kg`]] : [])]} />} />
                  <Line dataKey="avg7" stroke={CHART.main} strokeWidth={2} dot={false} isAnimationActive={false} connectNulls />
                  <Scatter dataKey="kg" fill={CHART.secondary} isAnimationActive={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {hideCalories ? <p className="text-xs text-mf-muted mb-6" data-testid="journey-kcal-hidden">Calorie charts are hidden (Settings → Nutrition &amp; health).</p> : <>
        {/* calories eaten vs target */}
        <section className="glass rounded-3xl p-5 sm:p-6 mb-6" aria-label="Calories eaten vs target" data-testid="journey-eaten">
          <p className="text-white font-semibold">Calories eaten vs your target</p>
          <p className="text-xs text-mf-muted mt-1 mb-4">{t?.ready ? `Target ${t.targets.kcal} kcal a day (today's targets). Days without meals show no bar: no data, not 0.` : t ? <>Add your {t.missing.join(', ')} in <Link to="/settings/profile" className="text-mf-lime underline">your profile</Link> to see a target.</> : ' '}</p>
          {!data ? <Skeleton className="h-56" /> : loggedDays.length === 0 ? (
            <p className="text-sm text-mf-muted py-10 text-center">No meals logged in this period. <Link to="/nutrition/log" className="text-mf-lime underline">Log a meal</Link></p>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: 160 }}>
                <ComposedChart data={days} margin={{ top: 8, right: 8, bottom: 0, left: -6 }} barCategoryGap="20%">
                  <CartesianGrid {...GRID} />
                  <XAxis dataKey="date" tickFormatter={short} {...AXIS} minTickGap={24} />
                  <YAxis {...AXIS} width={48} />
                  <Tooltip cursor={{ fill: 'rgba(255,255,255,0.04)' }} content={<Tip rows={(p) => [['Eaten', p.kcal == null ? 'no data' : `${p.kcal} kcal`], ...(p.target_kcal ? [['Target', `${p.target_kcal} kcal`]] : [])]} />} />
                  <Legend wrapperStyle={{ fontSize: 12, color: CHART.axis }} />
                  <Bar dataKey="kcal" name="Eaten" fill={CHART.main} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  {t?.ready && <Line dataKey="target_kcal" name="Daily target" stroke={CHART.secondary} strokeDasharray="5 4" strokeWidth={2} dot={false} isAnimationActive={false} />}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        {/* workout calories — separate, never added to the budget */}
        <section className="glass rounded-3xl p-5 sm:p-6 mb-6" aria-label="Workout calories" data-testid="journey-burn">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-white font-semibold flex items-center gap-2"><Flame size={16} className="text-mf-lime" /> Workout calories (≈ estimate)</p>
              <p className="text-xs text-mf-muted mt-1 mb-4">Shown on their own: they are not added to your food budget, because your activity level already counts your usual training.</p>
              {data?.burn_default_weight && <p className="text-xs text-mf-muted -mt-3 mb-4" data-testid="journey-burn-default">Based on {DEFAULT_WEIGHT_KG} kg; add your weight in Profile for accuracy.</p>}
            </div>
            <Button variant="secondary" size="sm" onClick={() => setMethod(true)}><Info size={14} className="mr-1.5" /> Method</Button>
          </div>
          {!data ? <Skeleton className="h-40" /> : burnDays.length === 0 ? (
            <p className="text-sm text-mf-muted py-8 text-center">No completed workouts in this period.</p>
          ) : (
            <div className="h-40">
              <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: 160 }}>
                <BarChart data={days} margin={{ top: 8, right: 8, bottom: 0, left: -12 }} barCategoryGap="20%">
                  <CartesianGrid {...GRID} />
                  <XAxis dataKey="date" tickFormatter={short} {...AXIS} minTickGap={24} />
                  <YAxis {...AXIS} width={44} />
                  <Tooltip cursor={{ fill: 'rgba(255,255,255,0.04)' }} content={<Tip rows={(p) => [['Workouts', p.workout_sessions], ['≈ burned', p.workout_kcal == null ? 'none' : `${p.workout_kcal} kcal`]]} />} />
                  <Bar dataKey="workout_kcal" name="Workout kcal" fill={CHART.tertiary} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        </>}

        {/* weekly trend */}
        <section aria-label="Weekly trend" className="mb-6">
          <h2 className="text-white font-semibold mb-3">Week by week</h2>
          {!data ? <Skeleton className="h-24" /> : (
            <div className="glass rounded-3xl divide-y divide-white/[0.06]" data-testid="journey-weeks">
              {[...data.weeks_summary].reverse().filter((w) => w.days_logged || w.workouts || w.weight_change_kg != null).map((w) => (
                <div key={w.week_start} className="px-5 py-3">
                  <p className="text-white text-sm">Week of {short(w.week_start)}</p>
                  <p className="text-xs text-mf-muted mt-0.5">{weekSentence(w, hideCalories)}</p>
                </div>
              ))}
              {data.weeks_summary.every((w) => !w.days_logged && !w.workouts && w.weight_change_kg == null) && (
                <p className="px-5 py-4 text-sm text-mf-muted">Nothing logged in this period yet.</p>
              )}
            </div>
          )}
        </section>
        <p className="text-[11px] text-mf-muted">{ESTIMATE_NOTE}</p>

        <Modal open={method} onClose={() => setMethod(false)} title="Workout calories">
          <div className="space-y-3 text-sm text-white/90">
            <p>kcal ≈ MET × your weight (kg) × active time (hours). One MET is 1 kcal per kg per hour. The same calculation as your Session Summary and Analytics.</p>
            <p>MET values from the <b>2024 Adult Compendium of Physical Activities</b> (Herrmann et al., J Sport Health Sci 2024), moving with your pace (valid reps per active minute) between the general and the high-intensity value:</p>
            <ul className="list-disc ml-5 text-white/80">
              <li>Squat, push-up: <b>{MET_RANGE.squat.met[0]}–{MET_RANGE.squat.met[1]}</b> (codes {MET_RANGE.squat.codes.join(' / ')}, body-weight resistance exercises, general → high intensity)</li>
              <li>Curl, shoulder press, side bend (and earlier rows): <b>{MET_RANGE.dumbbell_bicep_curl.met[0]}–{MET_RANGE.dumbbell_bicep_curl.met[1]}</b> (codes {MET_RANGE.dumbbell_bicep_curl.codes.join(' / ')}, resistance training → vigorous effort)</li>
            </ul>
            <p className="text-xs text-mf-muted" data-testid="journey-burn-weight">{data?.burn_default_weight ? `Based on ${DEFAULT_WEIGHT_KG} kg; add your weight in Profile for accuracy.` : `Based on your profile weight${data?.burn_weight_kg ? ` (${data.burn_weight_kg} kg)` : ''}.`}</p>
            <p className="text-xs text-mf-muted">Active time is the time the camera saw you exercising, not rest between sets. Posture analysis is not counted. Real burn varies from person to person.</p>
          </div>
        </Modal>
      </main>
    </div>
  )
}

export default JourneyPage
