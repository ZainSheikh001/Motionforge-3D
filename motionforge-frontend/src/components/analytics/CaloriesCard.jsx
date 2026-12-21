import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Flame } from 'lucide-react'
import Card from '../ui/Card'
import { Skeleton } from '../ui/DataStates'
import { CHART, AXIS, GRID, TOOLTIP_CLASS } from '../../theme/chartTheme'

const Tip = ({ active, payload, label }) => {
  if (!active || !payload?.length) return null
  const p = payload[0].payload
  return (
    <div className={TOOLTIP_CLASS}>
      <p className="text-mf-muted text-xs mb-1">{label}</p>
      <p className="text-white font-semibold">≈ {p.kcal} kcal</p>
      <p className="text-mf-muted text-xs">{p.sessions} {p.sessions === 1 ? 'session' : 'sessions'}</p>
    </div>
  )
}

/**
 * SRS FE-2: "Calories burned" next to the performance charts, all users. Same Day / Week / Month periods, sessions
 * and timezone as the charts above (GET /analytics/calories). Never fake data: empty state with no sessions; the
 * change vs the previous period only when that period had sessions ("First week" otherwise).
 */
const CaloriesCard = ({ data, loading, error, none }) => (
  <Card className="mb-6" data-testid="analytics-calories">
    <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
      <h3 className="mf-display text-white text-3xl flex items-center gap-2"><Flame size={22} className="text-mf-lime" /> Calories Burned</h3>
      {data && data.sessions > 0 && (
        <div className="text-right">
          <p className="text-white font-semibold" data-testid="calories-total">{data.total_text}</p>
          <p className="text-xs text-mf-muted" data-testid="calories-delta">{data.delta_text}</p>
        </div>
      )}
    </div>
    {loading && !data ? <Skeleton className="h-[200px] w-full" />
      : error && !data ? <p className="text-mf-muted text-sm">Calories couldn't load. Check your connection.</p>
      : !data || data.sessions === 0 ? (
        <p className="text-mf-muted text-sm" data-testid="calories-empty">No completed sessions {none} yet: calories burned appear after your first workout.</p>
      ) : <>
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={data.buckets}>
            <CartesianGrid {...GRID} />
            <XAxis dataKey="label" {...AXIS} />
            <YAxis {...AXIS} allowDecimals={false} />
            <Tooltip content={<Tip />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
            <Bar dataKey="kcal" name="kcal" fill={CHART.main} radius={[8, 8, 0, 0]} maxBarSize={36} />
          </BarChart>
        </ResponsiveContainer>
        <p className="text-[11px] text-mf-muted mt-3">
          Estimate: MET × body weight × active time, MET from the 2024 Compendium of Physical Activities, adjusted by your pace.
          {data.default_weight ? ' Based on 70 kg: add your weight in Profile for accuracy.' : ` Based on ${data.weight_kg} kg.`}
        </p>
      </>}
  </Card>
)

export default CaloriesCard
