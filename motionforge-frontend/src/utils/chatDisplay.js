/** AI Chatbot Assistant (2026-12-05): display helpers. Pure. */

/** A failed request → the line shown under the chat. */
export function chatErrorText(err) {
  const status = err?.response?.status
  const detail = err?.response?.data?.detail
  if (status === 503 || status === 429 || status === 409) return typeof detail === 'string' ? detail : 'The assistant is busy. Please try again.'
  if (status === 422) return 'Please write a shorter question (up to 1,000 characters).'
  if (err?.code === 'ECONNABORTED') return 'The assistant took too long. Please try again.'
  if (!err?.response) return "You're offline or the server can't be reached. Your question wasn't sent."
  return "The assistant couldn't answer. Please try again."
}

/** "10:24" in the user's locale, from an ISO time. */
export function chatTime(iso) {
  const d = iso ? new Date(iso) : null
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''
}

/** The answer's text → blocks: paragraphs and "- " / "• " bullet lists (plain text only, never HTML). */
export function answerBlocks(text) {
  const blocks = []
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trimEnd()
    const m = line.match(/^\s*(?:[-•*]|\d+[.)])\s+(.*)$/)
    if (m) {
      const last = blocks.at(-1)
      if (last?.type === 'list') last.items.push(m[1])
      else blocks.push({ type: 'list', items: [m[1]] })
    } else if (line.trim()) {
      const last = blocks.at(-1)
      if (last?.type === 'p' && !last.closed) last.text += ` ${line.trim()}`
      else blocks.push({ type: 'p', text: line.trim() })
    } else if (blocks.at(-1)?.type === 'p') blocks.at(-1).closed = true
  }
  return blocks.map(({ closed, ...b }) => b)   // eslint-disable-line no-unused-vars
}

/** The one-time notice (what is sent where) — per user, on this device. */
export const chatNoticeKey = (userId) => `mf_chat_notice:${userId ?? 'anon'}`
