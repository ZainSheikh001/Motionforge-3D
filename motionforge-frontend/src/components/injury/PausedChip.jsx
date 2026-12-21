import { Link } from 'react-router-dom'
import { PauseCircle, TrendingDown } from 'lucide-react'
import { isEnabled } from '../../utils/features'
import { pauseFor } from '../../hooks/useInjuryGate'
import { regionWordOf, shortDate } from '../../utils/injuryLoadRules'

/** My Plan / Today's Workout (display only): "Paused · knee High" for an exercise loading a joint at High (score). */
export default function PausedChip({ exercise, paused }) {
  if (!isEnabled('injury')) return null
  const p = pauseFor(paused, exercise)
  if (!p) return null
  return (
    // a card-width box (not a pill): it wraps cleanly in narrow plan columns
    <div className="mt-2 flex items-start gap-2 rounded-2xl bg-mf-danger/10 border border-mf-danger/40 px-3 py-2 text-xs text-white" data-testid={`paused-chip-${exercise}`}>
      <PauseCircle size={14} className="text-mf-danger shrink-0 mt-px" />
      <div className="min-w-0">
        <p className="font-semibold">Paused · {regionWordOf(p.key)} High</p>
        <p className="text-mf-muted mt-0.5">
          {p.ends ? `Until ${shortDate(p.ends)} at the latest · ` : ''}
          <Link to="/injury/recommendations" className="text-mf-lime underline underline-offset-2 mf-focus rounded">Alternatives</Link>
        </p>
      </div>
    </div>
  )
}

/** "Lighter · shoulder Medium" for an exercise on the Medium load rule (injuryLoadRules.loadTag); null otherwise. */
export function LighterChip({ exercise, load }) {
  if (!isEnabled('injury') || !load?.tag || load.action === 'paused') return null
  return (
    <span className="inline-flex items-center gap-1.5 mt-1.5 px-2.5 py-0.5 rounded-full bg-white/[0.06] border border-white/15 text-[11px] text-white" data-testid={`lighter-chip-${exercise}`}>
      <TrendingDown size={12} className="text-white/80" /> {load.tag}
    </span>
  )
}
