import { Link } from 'react-router-dom'
import { BedDouble, PauseCircle } from 'lucide-react'
import useBodyCheck from './useBodyCheck'
import { isEnabled } from '../utils/features'
import { REGION_TITLE, exerciseWord, safeAlternatives } from '../utils/injuryLibrary'
import { askJoints, jointsToday, lockHolds, pauseOf, pausesWhy, planLevel } from '../utils/injuryLoadRules'
import { INJURY_EXERCISE_REGIONS } from '../utils/constants'

/** The pause (if any) that stops an exercise (one rule, utils/injuryLoadRules.pauseOf — also used by the Dashboard). */
export const pauseFor = pauseOf

/**
 * The pauses for this session (simple Joint Health, 2026-12-09): every joint whose plan level today is High — its SCORE
 * is High (backend `paused`, with `ends`) and the Start check-in didn't make it lighter, or the user answered "High"
 * (`today`: set by today's answer). `answers` = this session's Start answers per joint.
 */
export function sessionPauses(regions = {}, paused = {}, answers = {}) {
  const out = {}
  for (const [r, g] of Object.entries(regions ?? {})) {
    if (planLevel(g?.level ?? null, answers[r] ?? null) !== 'High') continue
    out[r] = { ...(paused?.[r] ?? { rule: 'score_high', score: g?.score ?? null }), today: answers[r] === 'High' }
  }
  return out
}

/**
 * Workout Setup (injury module, flag `injury`):
 *   paused    the exercise loads a joint at High (score), or answered "High" at Start → alternatives that don't load it.
 *             Before the Start check-in a score pause can still become a lighter session (`askable`: Start asks first)
 *   restDay   every exercise of today's plan is paused → a rest day or an exercise that doesn't load the paused joint
 *   gate(fn)  starts the session
 */
export default function useInjuryGate(exercise, _profile, today = [], onPick = null, { answers = {}, lock = null } = {}) {
  const on = isEnabled('injury')
  const body = useBodyCheck()
  const regions = on ? body.data?.regions ?? {} : {}
  // today's lock (the exercise's first set already started) keeps the answers it was made with; the check-in can still
  // make a score pause lighter only when it wasn't asked yet for this exercise today
  const locked = lockHolds(lock, jointsToday(exercise, regions))
  const eff = locked ? { ...(lock.answers ?? {}), ...answers } : answers
  const paused = on ? sessionPauses(regions, body.data?.paused ?? {}, eff) : {}
  const pause = on ? pauseFor(paused, exercise) : null
  // every paused joint this exercise loads (knee AND back), not only the first
  const pauseList = on ? (INJURY_EXERCISE_REGIONS[exercise] ?? []).filter((r) => paused[r]).map((r) => ({ ...paused[r], key: r })) : []
  const pausedNames = pauseList.map((p) => REGION_TITLE[p.key]?.toLowerCase() ?? p.key)
  const ask = on && !locked ? askJoints(exercise, regions, answers) : []
  const askable = ask.length > 0
  const allPaused = on && today.length > 0 && today.every((e) => pauseFor(paused, e))
  const alternatives = on ? safeAlternatives(paused) : []
  const gate = (fn) => fn()

  const element = on ? (
    <>
      {allPaused && !askable && (
        <div className="glass rounded-3xl px-4 py-4 mb-3 text-sm text-white space-y-2" data-testid="setup-rest-day">
          <p className="flex gap-2 font-semibold"><BedDouble size={18} className="text-mf-lime shrink-0" />
            {alternatives.length ? 'Everything in today’s plan is paused. Take a rest day, or train an exercise that doesn’t load the paused joint:' : 'Everything in today’s plan is paused, and every other exercise is paused too: take a rest day.'}</p>
          {alternatives.length > 0 && (
            <div className="flex flex-wrap gap-2 pl-7">
              {alternatives.map((e) => <button key={e} type="button" onClick={() => onPick?.(e, { from: today.find((x) => pauseFor(paused, x)) ?? exercise })} className="px-3 h-8 rounded-full bg-white/10 mf-focus">Track it as {exerciseWord(e)}</button>)}
            </div>
          )}
        </div>
      )}
      {pause && (
        <div className="glass rounded-3xl px-4 py-3 mb-3 text-sm text-white space-y-2" data-testid="setup-paused">
          <p className="flex gap-2">
            <PauseCircle size={18} className="text-mf-danger shrink-0" />
            <span data-testid="setup-paused-why">Paused · {pausedNames.length ? pausedNames.join(' and ') : REGION_TITLE[pause.key]?.toLowerCase() ?? pause.key} High: {pausesWhy(pauseList.length ? pauseList : [pause])}.
              {askable && !pause.today ? ' Press Start to tell us how it feels today: Low or Medium gives a lighter session.' : ''}</span>
          </p>
          <div className="flex flex-wrap items-center gap-3 pl-7">
            {alternatives.length > 0 && <span className="text-white/80">Try instead: {alternatives.map((e) => <button key={e} type="button" onClick={() => onPick?.(e, { from: exercise })} className="ml-1 text-mf-lime underline" data-testid={`track-as-${e}`}>Track it as {exerciseWord(e)}</button>)}</span>}
            <Link to="/injury/recommendations" className="text-mf-lime underline">More options</Link>
          </div>
        </div>
      )}
    </>
  ) : null
  return { paused: !!pause, askable, ask, restDay: allPaused, gate, element, regions, reload: body.reload, pause }
}
