import { useState, useRef, useEffect, useCallback } from 'react'
import { Send, Bot, Trash2, ShieldCheck, RotateCcw, Database } from 'lucide-react'
import Button from '../../components/ui/Button'
import LoadingSpinner from '../../components/ui/LoadingSpinner'
import useAuthStore from '../../store/authStore'
import { sendChatMessage, getChatHistory, clearChatHistory } from '../../services/api'
import { chatErrorText, chatTime, answerBlocks, chatNoticeKey } from '../../utils/chatDisplay'

/**
 * AI Chatbot Assistant (SRS 1.7.10, final release).
 * FE-1: questions about form, training and progress in a chat. FE-2: every answer uses the user's own saved history
 * (the backend retrieves their sessions, faults, body check, plan, XP and nutrition for each question).
 * The model is Claude on the team's server: an answer takes about 10–20 s. Never video: only saved scores and counts.
 */
const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return undefined } }

/** **bold** → <strong>, everything else as plain text (never HTML from the model). */
const Inline = ({ text }) => String(text).split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
  part.startsWith('**') && part.endsWith('**') && part.length > 4 ? <strong key={i} className="text-white">{part.slice(2, -2)}</strong> : <span key={i}>{part}</span>)

const AnswerText = ({ text }) => (
  <div className="space-y-2">
    {answerBlocks(text).map((b, i) => (b.type === 'list'
      ? <ul key={i} className="list-disc pl-5 space-y-1">{b.items.map((it, j) => <li key={j}><Inline text={it} /></li>)}</ul>
      : <p key={i}><Inline text={b.text} /></p>))}
  </div>
)

const TypingIndicator = () => (
  <div className="flex items-end gap-2 mb-4" data-testid="chat-typing">
    <div className="w-7 h-7 rounded-full bg-mf-lime/10 flex items-center justify-center shrink-0">
      <Bot size={14} className="text-mf-lime" />
    </div>
    <div className="bg-white/[0.04] rounded-2xl rounded-bl-sm px-4 py-3">
      <div className="flex gap-1 items-center h-4" aria-hidden="true">
        {[0, 150, 300].map((delay) => (
          <span key={delay} className="w-2 h-2 bg-mf-muted rounded-full animate-bounce motion-reduce:animate-none" style={{ animationDelay: `${delay}ms` }} />
        ))}
      </div>
      <p className="text-[11px] text-mf-muted mt-2">Looking at your workouts… this can take up to 20 s.</p>
    </div>
  </div>
)

const Notice = ({ onAccept }) => (
  <div className="max-w-lg mx-auto glass rounded-3xl p-5 space-y-3 text-sm text-white/90" data-testid="chat-notice">
    <p className="flex gap-2 text-white font-semibold"><ShieldCheck size={18} className="text-mf-lime shrink-0 mt-0.5" /> Before you start</p>
    <ul className="list-disc pl-5 space-y-1.5">
      <li>To answer, your question and a <b>summary of your own training data</b> (session scores, valid reps, form faults, body check and pain check-ins, plan, XP and, if you use it, nutrition) are sent to <b>Claude (Anthropic)</b> through MotionForge's assistant server.</li>
      <li>Never video or camera images: they never leave your browser.</li>
      <li>Your chat is saved to your account. You can delete it here at any time; it is in Privacy → Export my data.</li>
      <li>General training guidance, not medical advice.</li>
    </ul>
    <Button onClick={onAccept} arrow>Got it</Button>
  </div>
)

const ChatbotPage = () => {
  const userId = useAuthStore((s) => s.user?.id ?? null)
  const [noticeOk, setNoticeOk] = useState(() => { try { return !!localStorage.getItem(chatNoticeKey(userId)) } catch { return false } })
  const [messages, setMessages] = useState([])       // { id, role: 'user'|'assistant', text, created_at, sources?, pending? }
  const [suggestions, setSuggestions] = useState([])
  const [load, setLoad] = useState({ loading: true, error: null, configured: true })
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState(null)
  const bottomRef = useRef(null)

  const seq = useRef(0)
  const loadHistory = useCallback(() => getChatHistory(tz())
      .then(({ data }) => {
        setMessages(data.items ?? [])
        setSuggestions(data.suggestions ?? [])
        setLoad({ loading: false, error: null, configured: data.configured !== false })
      })
      .catch((e) => setLoad({ loading: false, error: chatErrorText(e), configured: true })), [])
  useEffect(() => { loadHistory() }, [loadHistory])
  const retry = () => { setLoad((l) => ({ ...l, loading: true, error: null })); loadHistory() }
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages, sending])

  const accept = () => { try { localStorage.setItem(chatNoticeKey(userId), new Date().toISOString()) } catch { /* storage blocked */ } setNoticeOk(true) }

  const send = async (text) => {
    const q = text.trim()
    if (!q || sending) return
    setInput('')
    setError(null)
    setSending(true)
    const tmp = `tmp-${++seq.current}`
    setMessages((m) => [...m, { id: tmp, role: 'user', text: q, created_at: new Date().toISOString(), pending: true }])
    try {
      const { data } = await sendChatMessage(q, tz())
      setMessages((m) => [...m.filter((x) => x.id !== tmp), data.question, { ...data.answer, sources: data.sources ?? [] }])
    } catch (e) {
      setMessages((m) => m.filter((x) => x.id !== tmp))
      setInput(q)                                     // nothing was saved: give the question back
      setError(chatErrorText(e))
    } finally {
      setSending(false)
    }
  }

  const clear = async () => {
    if (!window.confirm('Delete your whole chat history?')) return
    try { await clearChatHistory(); setMessages([]) } catch (e) { setError(chatErrorText(e)) }
  }

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input) }
  }
  const isEmpty = messages.length === 0

  return (
    <div className="h-[calc(100vh-4rem)] lg:h-[calc(100vh-72px)]">
      <div className="flex flex-col h-full">
        {/* header */}
        <div className="bg-white/[0.04] border-b border-white/10 px-4 py-3 flex items-center gap-3 shrink-0">
          <div className="w-10 h-10 bg-mf-lime/10 rounded-full flex items-center justify-center"><Bot size={20} className="text-mf-lime" /></div>
          <div className="flex-1 min-w-0">
            <p className="text-white font-semibold text-sm">MotionForge AI Assistant</p>
            <p className="text-mf-muted text-xs truncate">Answers from your own workouts, form and progress</p>
          </div>
          {!isEmpty && (
            <button type="button" onClick={clear} className="text-mf-muted hover:text-white p-2 rounded-full mf-focus" aria-label="Delete chat history" data-testid="chat-clear">
              <Trash2 size={16} />
            </button>
          )}
        </div>

        {/* messages */}
        <div className="flex-1 overflow-y-auto px-4 py-4" aria-live="polite">
          {!noticeOk ? <Notice onAccept={accept} /> : load.loading ? (
            <div className="flex justify-center py-16"><LoadingSpinner /></div>
          ) : load.error ? (
            <div className="text-center py-16 space-y-3" data-testid="chat-load-error">
              <p className="text-white">{load.error}</p>
              <Button variant="secondary" onClick={retry}><RotateCcw size={14} className="mr-1 inline" /> Try again</Button>
            </div>
          ) : (
            <>
              {!load.configured && (
                <p className="max-w-lg mx-auto text-center text-sm text-white/80 glass rounded-2xl px-4 py-3 mb-4" data-testid="chat-offline">
                  The assistant isn't switched on for this server yet.
                </p>
              )}
              {isEmpty && (
                <div className="flex flex-col items-center justify-center gap-4 py-10">
                  <div className="w-16 h-16 bg-mf-lime/10 rounded-full flex items-center justify-center"><Bot size={32} className="text-mf-lime" /></div>
                  <p className="text-white font-semibold text-lg text-center">Ask about your form, training or progress</p>
                  <div className="flex flex-wrap gap-2 justify-center max-w-md" data-testid="chat-suggestions">
                    {suggestions.map((s) => (
                      <button key={s} type="button" onClick={() => send(s)} disabled={sending}
                        className="text-sm bg-white/[0.05] hover:bg-white/[0.08] border border-white/10 hover:border-mf-lime/50 text-white/80 hover:text-white rounded-xl px-4 py-2 transition-colors text-left mf-focus">
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {messages.map((msg) => (
                <div key={msg.id} className={['flex mb-4', msg.role === 'user' ? 'justify-end' : 'justify-start items-end gap-2'].join(' ')}>
                  {msg.role === 'assistant' && (
                    <div className="w-7 h-7 rounded-full bg-mf-lime/10 flex items-center justify-center shrink-0"><Bot size={14} className="text-mf-lime" /></div>
                  )}
                  <div className="min-w-0">
                    <div className={['rounded-2xl px-4 py-3 max-w-[85vw] sm:max-w-md md:max-w-lg text-sm leading-relaxed break-words',
                      msg.role === 'user' ? 'bg-mf-lime text-black rounded-br-sm whitespace-pre-line' : 'bg-white/[0.04] text-white/90 rounded-bl-sm'].join(' ')}>
                      {msg.role === 'user' ? msg.text : <AnswerText text={msg.text} />}
                    </div>
                    {msg.sources?.length > 0 && (
                      <p className="text-[11px] text-mf-muted mt-1 flex items-start gap-1" data-testid="chat-sources">
                        <Database size={11} className="mt-0.5 shrink-0" /> Based on: {msg.sources.join(' · ')}
                      </p>
                    )}
                    <p className={['text-[10px] text-mf-muted mt-1', msg.role === 'user' ? 'text-right' : ''].join(' ')}>
                      {msg.pending ? 'Sending…' : chatTime(msg.created_at)}
                    </p>
                  </div>
                </div>
              ))}
              {sending && <TypingIndicator />}
            </>
          )}
          <div ref={bottomRef} />
        </div>

        {/* input */}
        <div className="shrink-0 bg-black/60 border-t border-white/10 px-4 py-3">
          {error && <p className="text-mf-danger text-sm mb-2" role="alert" data-testid="chat-error">{error}</p>}
          <div className="flex gap-3 items-end">
            <textarea aria-label="Message" rows={1} value={input} maxLength={1000} disabled={!noticeOk}
              onChange={(e) => setInput(e.target.value)} onKeyDown={onKeyDown}
              placeholder="Ask about your form, training or progress…"
              className="flex-1 bg-white/[0.04] border border-white/10 rounded-xl px-4 py-3 text-sm text-white placeholder:text-mf-muted focus:outline-none focus:border-mf-lime resize-none transition-colors disabled:opacity-50"
              style={{ maxHeight: '100px', overflowY: 'auto' }} />
            <button type="button" onClick={() => send(input)} disabled={!noticeOk || !input.trim() || sending} aria-label="Send"
              className="w-10 h-10 bg-mf-lime hover:bg-mf-lime-hover disabled:opacity-40 disabled:cursor-not-allowed rounded-xl flex items-center justify-center shrink-0 transition-colors mf-focus">
              <Send size={16} className="text-black" />
            </button>
          </div>
          <p className="text-[10px] text-mf-muted mt-2 text-center">Answers use your own saved workouts. General guidance, not medical advice.</p>
        </div>
      </div>
    </div>
  )
}

export default ChatbotPage
