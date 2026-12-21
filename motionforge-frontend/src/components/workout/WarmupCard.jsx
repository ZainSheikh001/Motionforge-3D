import { useState } from 'react'
import { Flame, Play, CheckCircle2, RotateCcw } from 'lucide-react'
import { buildWarmup, warmupSteps, isWarmupDone, markWarmupDone } from '../../utils/warmup'
import { EXERCISE_DISPLAY } from '../../utils/exerciseCatalog'
import WarmupPlayer from './WarmupPlayer'

/**
 * Warm-up card on Workout Setup (utils/warmup.js + utils/warmupLibrary.js): the chosen exercise's own GIF moves.
 * "Start warm-up" opens the full-screen player (WarmupPlayer: GIF per move, countdown, Pause / Back / Next / Exit).
 * It never counts for XP, calories, analytics or Joint Health. "Done today" is remembered on this device.
 */
const WarmupPanel = ({ warmup, steps, sessionKey, userId, date, onStartSet, canStartSet, onBeforeStart }) => {
  const [phase, setPhase] = useState(() => (isWarmupDone(userId, date, sessionKey) ? 'done' : 'idle'))   // idle | done | skipped
  const [open, setOpen] = useState(false)

  const player = open && (
    <WarmupPlayer steps={steps} practice={warmup.practice}
      onClose={() => setOpen(false)}
      onFinish={() => { markWarmupDone(userId, date, sessionKey); setPhase('done') }}
      canStartSet={canStartSet && !!onStartSet}
      onStartSet={() => { setOpen(false); onStartSet?.() }} />
  )
  // onBeforeStart(open): Workout Setup's Start check-in runs first ("How does it feel today?"), then opens the player
  const start = () => (onBeforeStart ? onBeforeStart(() => setOpen(true)) : setOpen(true))

  if (phase === 'skipped') {
    return (
      <div className="flex items-center justify-between gap-3 bg-white/[0.03] border border-white/[0.06] rounded-2xl px-4 py-3" data-testid="warmup-skipped">
        <p className="text-xs text-mf-muted">Warm-up skipped</p>
        <button type="button" onClick={start} className="text-xs text-mf-lime font-semibold hover:underline mf-focus">Start warm-up</button>
        {player}
      </div>
    )
  }

  if (phase === 'done') {
    return (
      <div className="flex items-center justify-between gap-3 bg-mf-lime/[0.07] border border-mf-lime/25 rounded-2xl px-4 py-3" data-testid="warmup-done">
        <p className="text-sm text-white flex items-center gap-2">
          <CheckCircle2 size={16} className="text-mf-lime shrink-0" /> Warm-up done: ready for your set
        </p>
        <button type="button" onClick={start} className="text-xs text-mf-muted hover:text-white flex items-center gap-1 mf-focus">
          <RotateCcw size={12} /> Again
        </button>
        {player}
      </div>
    )
  }

  const exNames = [...new Set(warmup.practice.map((p) => EXERCISE_DISPLAY[p.exercise] ?? p.exercise))]
  return (
    <div className="bg-white/[0.04] border border-white/[0.08] rounded-2xl px-4 py-4" data-testid="warmup-card">
      <div className="flex items-start gap-2.5 mb-3">
        <Flame size={16} className="text-mf-lime mt-0.5 shrink-0" />
        <div>
          <p className="text-white text-sm font-semibold">Warm up first (about {warmup.estMinutes} min)</p>
          <p className="text-xs text-mf-muted mt-0.5">
            {warmup.moves.map((m) => m.name.split(',')[0].replace(/ \(.*\)/, '')).join(' · ')}
            {exNames.length ? ` for ${exNames.join(', ')}` : ''}, then a light practice set. Guided with a GIF and a timer; no camera,
            doesn&apos;t count toward XP.
          </p>
        </div>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={start}
          className="flex-1 flex items-center justify-center gap-1.5 rounded-full bg-mf-lime text-black text-sm font-semibold py-2 hover:bg-mf-lime-hover transition-colors mf-focus">
          <Play size={14} /> Start warm-up
        </button>
        <button type="button" onClick={() => setPhase('skipped')}
          className="px-4 rounded-full border border-white/15 text-sm text-mf-muted hover:text-white hover:border-white/30 transition-colors mf-focus">
          Skip
        </button>
      </div>
      {player}
    </div>
  )
}

/**
 * exercises: the chosen exercise (a list, so a session of several can be passed); jointLevels: Joint Health
 * regions; onStartSet / canStartSet: the Setup page's Start Session (offered on the player's finish screen);
 * onBeforeStart(open): runs before the player opens (the Start check-in pop-up comes before the warm-up).
 * A different set of exercises, day or account starts a fresh warm-up (the key remounts the panel).
 */
const WarmupCard = ({ exercises = [], jointLevels = {}, userId, date, onStartSet, canStartSet = false, onBeforeStart = null }) => {
  const keys = exercises.filter((e) => e && e !== 'posture_analysis')
  if (!keys.length) return null                              // posture analysis: no reps, no warm-up card
  const warmup = buildWarmup(keys, jointLevels)
  const steps = warmupSteps(warmup)
  if (!steps.length) return null                             // an exercise without warm-up moves: no card
  const sessionKey = keys.join('+')
  return (
    <WarmupPanel key={`${sessionKey}|${date}|${userId ?? ''}`} warmup={warmup} steps={steps} sessionKey={sessionKey}
      userId={userId} date={date} onStartSet={onStartSet} canStartSet={canStartSet} onBeforeStart={onBeforeStart} />
  )
}

export default WarmupCard
