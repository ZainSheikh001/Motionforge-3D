import { useEffect, useState } from 'react'
import { Target, Play } from 'lucide-react'
import Card from '../ui/Card'
import { setSummary } from '../../utils/setTracker'
import { parseTime } from '../../utils/sessionDisplay'

/**
 * Summary card for one set (one set = one session): "Set 1 of 3 done · Next: Set 2 (rest 90 s
 * recommended)" with a "Start Set 2" button showing the rest countdown (press it any time), or
 * "All 3 sets done 🎉", or — ended before the set's reps — "next start repeats Set N".
 * Nothing for the 60-s challenge or older sessions.
 */
/** E2E 2026-12-06: "All 1 sets done" → "Set done"; a custom (free) workout isn't "exercise complete for today" (only the plan
 *  is). setTracker (frozen) builds the title; this only rewords the finished case. */
function doneTitle(sum, record) {
  if (sum.kind !== 'done') return sum.title
  const n = record?.target?.sets ?? 1
  const head = n === 1 ? 'Set done 🎉' : `All ${n} sets done 🎉`
  return record?.source === 'plan' ? `${head} – exercise complete for today` : head
}

const SetResultCard = ({ record, onStartSet }) => {
  const sum = setSummary(record)
  const restS = record?.target?.rest_s ?? 0
  const endedAt = parseTime(record?.ended_at)?.getTime() ?? null
  const [restLeft, setRestLeft] = useState(null)       // filled by the timer (no clock reads in render)
  useEffect(() => {
    if (!sum || sum.kind !== 'next' || endedAt == null) return undefined
    const tick = () => setRestLeft(Math.max(0, Math.ceil(restS - (Date.now() - endedAt) / 1000)))
    const first = window.setTimeout(tick, 0)
    const id = window.setInterval(tick, 500)
    return () => { window.clearTimeout(first); window.clearInterval(id) }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sum?.kind, endedAt, restS])
  if (!sum) return null
  const tone = sum.kind === 'repeat' ? '' : sum.kind === 'done' ? 'glass-lime border-mf-lime/50' : 'border-mf-lime/30'
  return (
    <Card className={['mb-6 border', tone].join(' ')} data-testid="set-result" data-kind={sum.kind}>
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex items-start gap-3 flex-1">
          <span className={['w-11 h-11 rounded-full flex items-center justify-center shrink-0', sum.kind === 'repeat' ? 'bg-white/[0.06] text-white' : 'bg-mf-lime text-black'].join(' ')}>
            <Target size={19} />
          </span>
          <div className="flex-1">
            <p className="mf-display text-white text-3xl leading-tight">{doneTitle(sum, record)}</p>
            {sum.detail && <p className="text-mf-muted text-sm mt-1">{sum.detail}</p>}
          </div>
        </div>
        {sum.nextSet && onStartSet && (
          <button type="button" onClick={() => onStartSet(sum.nextSet)} data-testid="start-next-set"
            className="mf-glow-pulse group shrink-0 inline-flex h-14 items-center gap-3 pl-6 pr-2 rounded-full bg-mf-lime hover:bg-mf-lime-hover text-black font-display text-xl tracking-wide uppercase transition-colors mf-focus">
            <span className="pt-[3px]">{sum.kind === 'repeat' ? `Repeat Set ${sum.nextSet}` : `Start Set ${sum.nextSet}`}</span>
            {sum.kind === 'next' && restLeft > 0 && <span className="font-sans text-xs font-semibold normal-case tabular-nums text-black/70 pt-0.5">rest {restLeft}s</span>}
            <span className="w-10 h-10 rounded-full bg-black text-white flex items-center justify-center transition-transform duration-300 group-hover:-rotate-45"><Play size={15} /></span>
          </button>
        )}
      </div>
    </Card>
  )
}

export default SetResultCard
