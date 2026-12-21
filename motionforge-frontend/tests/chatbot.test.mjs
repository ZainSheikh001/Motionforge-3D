// AI Chatbot Assistant (SRS 1.7.10, 2026-12-05): the chat page, its display helpers and the API calls.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { chatErrorText, answerBlocks, chatNoticeKey, chatTime } from '../src/utils/chatDisplay.js'
import { FEATURES } from '../src/utils/features.js'

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('the flag is on (final release) and the route / nav / Dashboard card follow it', () => {
  assert.equal(FEATURES.chatbot, true)
  assert.match(read('src/App.jsx'), /path="\/chatbot" element=\{isEnabled\('chatbot'\) \? <ChatbotPage \/>/)
  assert.match(read('src/components/layout/navConfig.js'), /label: 'Chatbot',\s+to: '\/chatbot',\s+icon: MessageCircle, feature: 'chatbot'/)
})

test('answers render as paragraphs and bullet lists (plain text, never HTML)', () => {
  assert.deepEqual(answerBlocks('Your squat improved.\nNice work.\n\n- Knees out\n- Slow down\n2) Film from the front\n\nKeep going.'), [
    { type: 'p', text: 'Your squat improved. Nice work.' },
    { type: 'list', items: ['Knees out', 'Slow down', 'Film from the front'] },
    { type: 'p', text: 'Keep going.' },
  ])
  assert.deepEqual(answerBlocks(''), [])
  const page = read('src/pages/chatbot/ChatbotPage.jsx')
  assert.doesNotMatch(page, /dangerouslySetInnerHTML/)
})

test('errors: the server\'s own message for offline / limit / busy, safe text otherwise; nothing was saved → question kept', () => {
  assert.equal(chatErrorText({ response: { status: 503, data: { detail: "The assistant can't be reached right now. Please try again later." } } }),
    "The assistant can't be reached right now. Please try again later.")
  assert.match(chatErrorText({ response: { status: 429, data: { detail: "You've asked 60 questions" } } }), /60 questions/)
  assert.match(chatErrorText({ response: { status: 422 } }), /shorter question/)
  assert.match(chatErrorText({ code: 'ECONNABORTED', response: undefined }), /too long/)
  assert.match(chatErrorText({}), /offline/)
  assert.equal(chatTime('nope'), '')
  assert.equal(chatNoticeKey('u1'), 'mf_chat_notice:u1')
  assert.match(read('src/pages/chatbot/ChatbotPage.jsx'), /setInput\(q\)\s+\/\/ nothing was saved: give the question back/)
})

test('real API calls (no dummy answers): history + suggestions, send with the timezone and a long timeout, delete', () => {
  const page = read('src/pages/chatbot/ChatbotPage.jsx')
  assert.doesNotMatch(page, /DUMMY_RESPONSES|INITIAL_MESSAGES|setTimeout/)
  assert.match(page, /getChatHistory\(tz\(\)\)/)
  assert.match(page, /await sendChatMessage\(q, tz\(\)\)/)
  assert.match(page, /await clearChatHistory\(\)/)
  assert.match(page, /Based on: \{msg\.sources\.join\(' · '\)\}/)
  const api = read('src/services/api.js')
  assert.match(api, /api\.post\('\/chatbot\/message', \{ message, \.\.\.\(tz \? \{ tz \} : \{\}\) \}, \{ timeout: 170000 \}\)/)
  assert.match(api, /api\.get\('\/chatbot\/history', \{ params: tz \? \{ tz \} : \{\}, timeout: 30000 \}\)/)
})

test('the page first says what is sent where (no video), before any question can be asked', async () => {
  const mem = {}
  globalThis.localStorage ??= { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = String(v) }, removeItem: (k) => { delete mem[k] } }
  const { default: ChatbotPage } = await import('../src/pages/chatbot/ChatbotPage.jsx')
  const html = renderToString(createElement(MemoryRouter, null, createElement(ChatbotPage)))
  assert.match(html, /data-testid="chat-notice"/)
  assert.match(html, /summary of your own training data/)
  assert.match(html, /Claude \(Anthropic\)/)
  assert.match(html, /Never video or camera images/)
  assert.match(html, /<textarea[^>]*disabled=""/)                 // can't type until the notice is accepted
})
