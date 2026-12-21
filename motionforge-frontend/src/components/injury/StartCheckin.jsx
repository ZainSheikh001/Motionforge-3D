import { useState } from 'react'
import { AlertTriangle, CloudOff, X } from 'lucide-react'
import ConsentView from './ConsentView'
import Button from '../ui/Button'
import { DISCLAIMER } from '../../utils/injuryLibrary'
import { FEELS, regionWordOf } from '../../utils/injuryLoadRules'
import { clearBodyCheck, consentGivenLocally, giveConsent, loadConsent, saveCheckins } from '../../services/injuryService'

const TONE = { Low: 'bg-mf-lime text-black', Medium: 'bg-white text-black', High: 'bg-mf-danger text-white' }

/**
 * The Start check-in (simple Joint Health, 2026-12-09): ONE pop-up before the warm-up / the set, only for the joints the
 * exercise loads whose SCORE level is Medium or High (injuryLoadRules.askJoints). Per joint:
 *   "Your shoulder risk is Medium. How does it feel today?"  [Low] [Medium] [High]
 * One tap answers (and saves it: consent once, offline outbox); the last joint answered continues. Skip → the score level.
 * onDone({ joint: 'Low' | 'Medium' | 'High' | 'skipped' }) — the answers decide this session only (injuryLoadRules.todayLoad).
 */
export default function StartCheckin({ regions = [], levels = {}, onDone }) {
  const [answers, setAnswers] = useState({})
  const [state, setState] = useState({ busy: false, error: false, offline: false })
  const [consent, setConsent] = useState({ needed: false, busy: false, error: false, pending: null })

  const finish = (got) => onDone?.(Object.fromEntries(regions.map((r) => [r, got[r] ?? 'skipped'])))
  const record = (region, feel) => {
    const next = { ...answers, [region]: feel }
    setAnswers(next)
    if (regions.every((r) => next[r] != null) && feel !== 'High') finish(next)   // High: the doctor line stays visible
  }
  const send = async (region, feel) => {
    setState({ busy: true, error: false, offline: false })
    try {
      const r = await saveCheckins([{ region, feel }])
      clearBodyCheck()
      setState({ busy: false, error: false, offline: r.sent < r.queued })
    } catch {
      setState({ busy: false, error: true, offline: false })          // saved on this device (outbox); today still uses it
    }
  }
  const tap = async (region, feel) => {
    if (!consentGivenLocally()) {
      const c = await loadConsent().catch(() => null)
      if (!c?.given) { setConsent({ needed: true, busy: false, error: false, pending: { region, feel } }); return }
    }
    record(region, feel)
    send(region, feel)
  }
  const accept = async () => {
    setConsent((c) => ({ ...c, busy: true, error: false }))
    try {
      await giveConsent()
      const p = consent.pending
      setConsent({ needed: false, busy: false, error: false, pending: null })
      if (p) { record(p.region, p.feel); send(p.region, p.feel) }
    } catch { setConsent((c) => ({ ...c, busy: false, error: true })) }
  }
  // "Not now" on the consent: the answer still counts for today's session, it just isn't saved
  const noConsent = () => {
    const p = consent.pending
    setConsent({ needed: false, busy: false, error: false, pending: null })
    if (p) record(p.region, p.feel)
  }
  const allDone = regions.every((r) => answers[r] != null)

  if (consent.needed) {
    return <div className="p-1" data-testid="start-checkin-consent"><ConsentView onAccept={accept} onSkip={noConsent} busy={consent.busy} error={consent.error} /></div>
  }
  return (
    <section className="space-y-5" data-testid="start-checkin" aria-label="How does it feel today?">
      <div className="flex items-start justify-between gap-3">
        <p className="text-mf-muted text-xs">Your answer sets this joint’s risk level (Low / Medium / High); your next workouts move it from there. Skip = we keep your current level.</p>
        <button type="button" onClick={() => finish(answers)} className="text-mf-muted hover:text-white text-sm flex items-center gap-1 mf-focus rounded-full px-2" data-testid="start-checkin-skip">
          Skip <X size={14} />
        </button>
      </div>
      {regions.map((r) => (
        <div key={r} data-testid={`start-checkin-${r}`}>
          <p className="text-white font-semibold mb-3">Your {regionWordOf(r)} risk is {levels[r] ?? 'Medium'}. How does it feel today?</p>
          <div className="grid grid-cols-3 gap-2 items-start" role="radiogroup" aria-label={`How your ${regionWordOf(r)} feels today`}>
            {FEELS.map((f) => (
              <div key={f} className="flex flex-col gap-1.5">
                <button type="button" role="radio" aria-checked={answers[r] === f} disabled={state.busy} onClick={() => tap(r, f)}
                  data-testid={`start-checkin-${r}-${f}`}
                  className={['h-11 rounded-full text-sm font-semibold mf-focus transition-colors', answers[r] === f ? TONE[f] : 'glass text-white/85 hover:text-white'].join(' ')}>
                  {f}
                </button>
                {f === 'High' && (
                  <p className="flex gap-1 text-[11px] leading-snug text-mf-muted" data-testid={`start-checkin-${r}-doctor`}>
                    <AlertTriangle size={12} className="text-mf-danger shrink-0 mt-px" /> Sharp pain or swelling? Stop and see a doctor.
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
      {state.error && <p className="text-mf-danger text-sm">Couldn’t save it right now: today’s session still uses your answer.</p>}
      {state.offline && <p className="flex gap-2 text-mf-muted text-sm"><CloudOff size={16} className="shrink-0 mt-0.5" /> Saved on this device: it will sync when you’re online.</p>}
      {allDone && <div data-testid="start-checkin-continue"><Button onClick={() => finish(answers)} fullWidth arrow>Continue</Button></div>}
      <p className="text-mf-muted text-xs">{DISCLAIMER}</p>
    </section>
  )
}
