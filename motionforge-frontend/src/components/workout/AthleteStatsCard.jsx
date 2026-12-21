import { Gauge, Activity, TrendingDown, Timer, Award } from 'lucide-react'
import Card from '../ui/Card'

/**
 * "Athlete stats" on the Session Summary — Athlete-mode sessions only. Renders the record's
 * athlete_metrics (computed by utils/athleteMetrics.js from the per-rep data); nothing is
 * calculated here.
 */
const Stat = ({ icon: Icon, label, value, sub }) => (
  <div className="bg-white/[0.04] border border-white/[0.08] rounded-2xl px-4 py-3">
    <div className="flex items-center gap-2 text-mf-muted text-[11px] font-semibold uppercase tracking-wider mb-2"><Icon size={13} className="text-mf-athlete" /> {label}</div>
    <p className="mf-display text-white text-3xl">{value}</p>
    {sub && <p className="text-mf-muted text-xs mt-0.5">{sub}</p>}
  </div>
)

const AthleteStatsCard = ({ metrics, syncing = false }) => {
  if (!metrics) return null
  const { reps_per_min: rpm, consistency_pct: cons, fatigue, challenge } = metrics
  return (
    <Card className="mb-6 border-mf-athlete/30" data-testid="athlete-stats">
      <h3 className="mf-display text-white text-3xl mb-4 flex items-center gap-2">
        <Gauge size={18} className="text-mf-athlete" /> Athlete stats
      </h3>
      {challenge && (
        <div className="mb-3 flex items-center gap-4 bg-mf-athlete/10 border border-mf-athlete/35 rounded-2xl px-4 py-3">
          <Timer size={20} className="text-mf-athlete shrink-0" />
          <div className="flex-1">
            <p className="text-[11px] font-semibold text-mf-athlete uppercase tracking-wider">Max reps in {challenge.duration_s} s</p>
            <p className="mf-display text-white text-4xl">{challenge.score} valid reps</p>
          </div>
          <div className="text-right">
            {syncing ? (
              <p className="text-mf-muted text-sm">Personal best updates when your session syncs</p>
            ) : challenge.new_best ? (
              <p className="text-mf-lime text-sm font-semibold flex items-center gap-1 justify-end"><Award size={14} /> New personal best!</p>
            ) : (
              <p className="text-mf-muted text-sm">Personal best: <span className="text-white font-semibold">{challenge.personal_best}</span></p>
            )}
            {!syncing && challenge.new_best && challenge.previous_best != null && (
              <p className="text-mf-muted text-xs">Previous best: {challenge.previous_best}</p>
            )}
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Stat icon={Activity} label="Reps per minute" value={rpm ?? '—'} sub="valid reps / active minute" />
        <Stat icon={Gauge} label="Consistency" value={cons == null ? '—' : `${cons}%`}
          sub={cons == null ? 'needs 3+ valid reps' : 'reps within ±10% of your typical depth'} />
        <Stat icon={TrendingDown} label="Fatigue check"
          value={fatigue ? `${fatigue.first_third_accuracy} → ${fatigue.last_third_accuracy}` : '—'}
          sub={fatigue ? 'form score: first third → last third of reps' : 'needs 6+ valid reps'} />
      </div>
      {fatigue?.message && (
        <p className="mt-3 text-sm text-white bg-white/[0.05] border border-white/15 rounded-2xl px-4 py-2.5">{fatigue.message}</p>
      )}
    </Card>
  )
}

export default AthleteStatsCard
