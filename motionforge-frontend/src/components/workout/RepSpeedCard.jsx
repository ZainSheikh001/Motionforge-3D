import { Timer, Target, Check } from 'lucide-react'
import Card from '../ui/Card'
import { SPEED_LABELS } from '../../utils/repSpeed'

/**
 * "Speed" on the Session Summary and History (every exercise with reps): renders utils/repSpeed sessionSpeed(record)
 * — every valid rep's time from the saved record (grouped by exercise and set), the 2–4 s target and the coach's
 * advice. Nothing is calculated here.
 * Colours: controlled (on target) = lime (good), slow = white (in between), fast = red (slow down).
 */
const LABEL_CLASS = { fast: 'text-mf-danger', controlled: 'text-mf-lime', slow: 'text-white' }
const CHIP_CLASS = {
  fast: 'border-mf-danger/40 bg-mf-danger/10 text-white',
  controlled: 'border-mf-lime/30 bg-mf-lime/[0.07] text-white',
  slow: 'border-white/15 bg-white/[0.05] text-white',
}

const RepSpeedCard = ({ speed }) => {
  if (!speed) return null
  const { avg_text: avg, overall, counts, reps, pace, coach, group, accuracy, real_times: realTimes } = speed
  return (
    <Card className="mb-6" data-testid="rep-speed">
      <h3 className="mf-display text-white text-3xl mb-4 flex items-center gap-2">
        <Timer size={18} className="text-mf-lime" /> Speed
      </h3>
      <div className="bg-mf-lime/[0.06] border border-mf-lime/25 rounded-2xl px-4 py-3 mb-3" data-testid="rep-speed-coach">
        <p className="text-white text-sm font-semibold flex items-center gap-2" data-testid="rep-speed-target">
          <Target size={15} className="text-mf-lime shrink-0" /> {coach.target}
        </p>
        <p className="text-mf-muted text-xs mt-1" data-testid="rep-speed-result">{coach.result}</p>
        <p className="text-white text-sm mt-2" data-testid="rep-speed-message">{coach.advice}</p>
      </div>
      <div className="grid sm:grid-cols-2 gap-3 mb-3">
        <div className="bg-white/[0.04] border border-white/[0.08] rounded-2xl px-4 py-3">
          <p className="text-mf-muted text-[11px] font-semibold uppercase tracking-wider mb-1">Average</p>
          <p className="mf-display text-white text-3xl">{avg}</p>
          <p className={['text-xs mt-0.5', LABEL_CLASS[overall]].join(' ')}>{SPEED_LABELS[overall]}</p>
        </div>
        {pace && (
          <div className="bg-white/[0.04] border border-white/[0.08] rounded-2xl px-4 py-3">
            <p className="text-mf-muted text-[11px] font-semibold uppercase tracking-wider mb-1">Pace</p>
            <p className="mf-display text-white text-3xl">{pace.per_min} / min</p>
            <p className="text-xs text-mf-muted mt-0.5">{pace.text}</p>
          </div>
        )}
      </div>
      <p className="text-white text-sm font-semibold mb-2" data-testid="rep-speed-group">{group}</p>
      <ul className="grid sm:grid-cols-2 gap-1.5" aria-label="Speed of each rep" data-testid="rep-speed-list">
        {reps.map((r) => (
          <li key={r.rep_number} className={['text-xs rounded-xl border px-3 py-1.5 flex items-center gap-2', CHIP_CLASS[r.label]].join(' ')}>
            <span className="text-mf-muted w-7">#{r.n}</span>
            <span className="font-semibold">{r.text}</span>
            <span className={LABEL_CLASS[r.label]}>{SPEED_LABELS[r.label]}</span>
            {r.up_text && <span className="text-mf-muted ml-auto">{r.up_text} up · {r.down_text} down</span>}
            {r.in_target && <Check size={12} className={['text-mf-lime', r.up_text ? '' : 'ml-auto'].join(' ')} aria-label="in the target" />}
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-mf-muted mt-3">
        {counts.fast} fast · {counts.controlled} on target · {counts.slow} slow. Target 2–4 s a rep = a moderate,
        controlled speed (about 1–2 s up and 1–2 s down, ACSM guideline). Under 2 s = fast, over 4 s = slow.
        A rep is timed from the start position back to it; a pause there between reps isn't counted.{' '}
        {realTimes ? accuracy : 'Older session: times run from leaving the start position to coming back to it.'}
      </p>
    </Card>
  )
}

export default RepSpeedCard
