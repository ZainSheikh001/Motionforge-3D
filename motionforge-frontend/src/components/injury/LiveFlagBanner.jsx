import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { isEnabled } from '../../utils/features'
import { liveJoints } from '../../utils/injuryRisk'
import { regionOfKey } from '../../utils/injuryTracker'
import { bannerText } from '../../utils/injuryLibrary'
import { INJURY } from '../../utils/constants'
import { REGION_TITLE } from '../../utils/injuryLibrary'
import { JointChips } from './BodyCheckLine'

/**
 * Live "3 reps in a row" banner (injury module, UI only). It READS the engine's own flags: the same
 * `sessionInjury` the workout session runs (utils/movementSession.js) on the same rep objects the page already
 * holds (`sessionReps`) — nothing in the engine, rep counting or scoring is touched. Only flags of a body region
 * (INJURY_REGION_OF_KEY) are shown. "Slow down" hides it; "End set" calls the page's existing End.
 * No backdrop-filter (Live Workout rule): .glass-solid.
 */
const keyOf = (flag) => {
  const m = /^(.*) in \d+ reps in a row$/.exec(flag?.description ?? '')          // injuryRisk.js flag wording
  return m ? m[1].replace(/ /g, '_') : null
}

export default function LiveFlagBanner({ reps, exercise, onEndSet, activeSeconds = null }) {
  const live = useMemo(() => (isEnabled('injury') ? liveJoints(exercise, reps ?? [], activeSeconds) : null), [reps, exercise, activeSeconds])
  const flags = useMemo(() => (live?.flags ?? []).map(keyOf).filter((k) => k && regionOfKey(k)), [live])
  const [shown, setShown] = useState(null)
  const seen = useRef(0)
  useEffect(() => {
    if (flags.length > seen.current) setShown(flags[flags.length - 1])
    seen.current = flags.length
  }, [flags])
  const panel = live?.loaded.length ? (
    <div className="glass-solid rounded-2xl px-4 py-3 shrink-0" data-testid="live-joints">
      <p className="text-mf-muted text-[10px] font-semibold uppercase tracking-[0.16em] mb-2">This session</p>
      {live.joints.length
        ? <JointChips joints={live.joints} testid="live-joint-chips" />
        : <p className="text-xs text-white/70">{live.loaded.map((r) => REGION_TITLE[r]).join(' · ')}: no reps yet</p>}
    </div>
  ) : null
  if (!shown) return panel
  return (
    <>
    {panel}
    <div role="alert" data-testid="live-flag-banner"
      className="glass-solid rounded-3xl border border-mf-danger/50 px-4 py-3 flex flex-wrap items-center gap-3 text-white">
      <AlertTriangle size={18} className="text-mf-danger shrink-0" />
      <p className="flex-1 min-w-[12rem] text-sm font-semibold">{bannerText(shown, INJURY.CONSECUTIVE_REPS_THRESHOLD)}</p>
      <button type="button" onClick={() => setShown(null)} className="px-4 h-9 rounded-full bg-white/10 text-sm mf-focus">Slow down</button>
      <button type="button" onClick={() => { setShown(null); onEndSet?.() }} className="px-4 h-9 rounded-full bg-mf-danger text-white text-sm font-semibold mf-focus">End set</button>
    </div>
    </>
  )
}
