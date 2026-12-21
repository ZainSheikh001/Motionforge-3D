import { useCallback, useEffect, useRef, useState } from 'react'
import { Send, Bot, Info } from 'lucide-react'
import { SectionLabel } from '../../components/ui/Kit'
import useProfileStore from '../../store/profileStore'
import { loadLatestSessions, loadSessionDetail } from '../../services/insightsService'
import { matchIntent, buildAnswer, SUGGESTED_QUESTIONS } from '../../utils/coachKnowledge'
import { getPlanWeek } from '../../utils/workoutPlanGenerator'
import { INJURY_DISCLAIMER } from '../../utils/injuryRecommendations'
import CoachSuggestionsCard from '../../components/coach/CoachSuggestionsCard'
import { isEnabled } from '../../utils/features'

const NEEDS_SESSION = new Set(['not_counted', 'last_session'])
const timeNow = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
const WELCOME = { role: 'ai', text: 'Hi! Ask me about exercise form, why a rep wasn’t counted, form faults, XP or your sets. Try a suggested question below.', ts: null }

/** AI Coach (preview): answers come from utils/coachKnowledge.js on this device. The chat lives
 *  only in this component's state — nothing is stored or sent. */
const CoachPage = () => {
  const profile = useProfileStore((s) => s.profile)
  const [messages, setMessages] = useState([WELCOME])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const sessionsRef = useRef(null)          // latest summaries (loaded once, on first need)
  const detailRef = useRef({})              // id → detail
  const bottomRef = useRef(null)

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [messages])

  /** The saved session a question is about: the latest of that exercise, else the latest with reps. */
  const sessionFor = useCallback(async (exercise) => {
    try {
      sessionsRef.current ??= await loadLatestSessions(20)
      const list = sessionsRef.current.filter((s) => s.exercise_type !== 'posture_analysis' && (s.reps_valid + s.reps_rejected) > 0)
      const pick = exercise ? list.find((s) => s.exercise_type === exercise) : list[0]
      if (!pick) return null
      detailRef.current[pick.id] ??= await loadSessionDetail(pick.id)
      return detailRef.current[pick.id]
    } catch {
      return undefined                        // couldn't load: answered without the user's data
    }
  }, [])

  const send = useCallback(async (raw) => {
    const q = raw.trim()
    if (!q || busy) return
    setInput('')
    setMessages((m) => [...m, { role: 'user', text: q, ts: timeNow() }])
    setBusy(true)
    const match = matchIntent(q)
    const session = NEEDS_SESSION.has(match.intent) ? await sessionFor(match.exercise) : null
    let text = buildAnswer(match, { session: session ?? null, profile, planWeek: getPlanWeek() })
    if (session === undefined) text = `I couldn’t load your saved sessions right now, so this is general guidance.\n\n${text}`
    setMessages((m) => [...m, { role: 'ai', text, ts: timeNow() }])
    setBusy(false)
  }, [busy, profile, sessionFor])

  const onKey = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input) } }

  return (
    <div className="page-enter">
      <main className="pt-2 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto pb-10">
        <div className="pt-8 pb-5 md:pt-10">
          <SectionLabel>Coach</SectionLabel>
          <h1 className="mt-3 mf-display text-white text-5xl md:text-7xl">AI Coach</h1>
          <p className="text-mf-muted mt-3">AI Coach (preview) - full conversational assistant in the final release</p>
        </div>

        {isEnabled('journey') && <CoachSuggestionsCard />}

        <div id="coach-chat" className="glass rounded-3xl flex flex-col h-[calc(100vh-8rem)] min-h-[480px]">
          <div className="flex items-center gap-3 px-5 py-4 border-b border-white/10">
            <div className="w-10 h-10 bg-mf-lime/10 rounded-full flex items-center justify-center"><Bot size={20} className="text-mf-lime" /></div>
            <div>
              <p className="text-white font-semibold text-sm">MotionForge Coach</p>
              <p className="text-mf-muted text-xs">Answers on this device from the app’s own exercise rules and your saved sessions</p>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-5 py-4" aria-live="polite">
            {messages.map((m, i) => (
              <div key={i} className={['flex mb-4', m.role === 'user' ? 'justify-end' : 'justify-start items-end gap-2'].join(' ')}>
                {m.role === 'ai' && <div className="w-7 h-7 rounded-full bg-mf-lime/10 flex items-center justify-center shrink-0"><Bot size={14} className="text-mf-lime" /></div>}
                <div>
                  <div className={['rounded-2xl px-4 py-3 max-w-md md:max-w-xl text-sm whitespace-pre-line leading-relaxed',
                    m.role === 'user' ? 'bg-mf-lime text-black rounded-br-sm' : 'bg-white/[0.05] text-white rounded-bl-sm'].join(' ')}>
                    {m.text}
                  </div>
                  {m.ts && <p className={['text-[10px] text-mf-muted mt-1', m.role === 'user' ? 'text-right' : ''].join(' ')}>{m.ts}</p>}
                </div>
              </div>
            ))}
            {messages.length === 1 && (
              <div className="ml-9 flex flex-col items-start gap-2">
                <p className="text-mf-muted text-xs">Suggested questions</p>
                {SUGGESTED_QUESTIONS.map((s) => (
                  <button key={s} type="button" onClick={() => send(s)} disabled={busy}
                    className="text-sm glass hover:border-mf-lime/40 text-white/90 hover:text-white rounded-full px-4 py-2 transition-colors mf-focus disabled:opacity-50 text-left">
                    {s}
                  </button>
                ))}
              </div>
            )}
            {busy && <p className="text-mf-muted text-xs ml-9">Looking at your sessions…</p>}
            <div ref={bottomRef} />
          </div>

          <div className="border-t border-white/10 px-5 py-4">
            {messages.length > 1 && <div className="flex flex-wrap gap-2 mb-3">
              {SUGGESTED_QUESTIONS.map((s) => (
                <button key={s} type="button" onClick={() => send(s)} disabled={busy}
                  className="text-xs glass hover:border-mf-lime/40 text-white/80 hover:text-white rounded-full px-3 py-1.5 transition-colors mf-focus disabled:opacity-50">
                  {s}
                </button>
              ))}
            </div>}
            <div className="flex gap-3 items-end">
              <textarea aria-label="Message" rows={1} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={onKey}
                placeholder="Ask about form, reps, XP or your plan…"
                className="flex-1 bg-white/[0.04] border border-white/10 rounded-2xl px-4 py-3 text-sm text-white placeholder:text-mf-muted focus:outline-none focus:border-mf-lime resize-none"
                style={{ maxHeight: '100px' }} />
              <button type="button" onClick={() => send(input)} disabled={!input.trim() || busy} aria-label="Send"
                className="w-11 h-11 bg-mf-lime hover:bg-mf-lime-hover disabled:opacity-40 disabled:cursor-not-allowed rounded-full flex items-center justify-center shrink-0 transition-colors mf-focus">
                <Send size={16} className="text-black" />
              </button>
            </div>
          </div>
        </div>
        <p className="text-mf-muted text-xs mt-6 flex items-center gap-1.5"><Info size={12} /> {INJURY_DISCLAIMER}</p>
      </main>
    </div>
  )
}

export default CoachPage
