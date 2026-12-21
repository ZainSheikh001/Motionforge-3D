import { useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { syncHabits } from '../../services/journeyService'
import { invalidateGamification } from '../../services/gamificationService'
import { usePreferences } from '../../services/preferencesService'

const nice = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : '')

/** Habit XP this week (Checkpoint 6b; nutrition layer ON). Consistency only — never for eating less or weight lost.
 *  Amounts are the team's design choices: day logged (2+ meals) +10, planned session done +15, protein target met
 *  +10, at most 150 a week. */
const HabitXpCard = ({ className = '' }) => {
  const prefs = usePreferences()
  const [s, setS] = useState(null)
  useEffect(() => {
    if (!prefs.nutrition_enabled) return undefined
    let alive = true
    syncHabits().then((d) => { if (alive) { setS(d); invalidateGamification() } }).catch(() => {})
    return () => { alive = false }
  }, [prefs.nutrition_enabled])
  if (!prefs.nutrition_enabled || !s) return null
  return (
    <section className={['glass rounded-3xl p-5', className].join(' ')} data-testid="habit-xp">
      <div className="flex items-center justify-between gap-3">
        <p className="text-white font-semibold flex items-center gap-2"><Sparkles size={16} className="text-mf-lime" /> Habit XP this week</p>
        <p className="mf-display text-2xl text-mf-lime">{s.week_xp}<span className="text-sm text-mf-muted"> / {s.cap}</span></p>
      </div>
      <div className="h-1.5 mt-2 bg-white/[0.08] rounded-full overflow-hidden"><div className="mf-fill h-full bg-mf-lime rounded-full" style={{ width: `${Math.min(100, (s.week_xp / s.cap) * 100)}%` }} /></div>
      {s.entries.length > 0 ? (
        <ul className="mt-3 space-y-1.5" data-testid="habit-xp-entries">
          {s.entries.slice(0, 8).map((e) => (
            <li key={e.source_id} className="flex items-center justify-between text-xs">
              <span className="text-white">{e.label} <span className="text-mf-muted">· {nice(e.day)}{e.capped ? ' · trimmed by the weekly cap' : ''}</span></span>
              <span className="text-mf-lime tabular-nums">+{e.amount} XP</span>
            </li>
          ))}
        </ul>
      ) : <p className="text-xs text-mf-muted mt-3">Log 2+ meals a day, finish a planned session, or reach your protein target to earn habit XP.</p>}
      <p className="text-[11px] text-mf-muted mt-3">For consistency only: day logged +10, planned session done +15, protein target met +10, up to 150 a week (the app's own amounts). Never for eating less or losing weight.</p>
    </section>
  )
}

export default HabitXpCard
