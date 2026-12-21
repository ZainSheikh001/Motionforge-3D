// Functional Testing — Live Workout, the parts that work without a person on camera (scope
// change): page load + set line, fake webcam allowed, manual End, double End, refresh mid-session,
// 60 s challenge timer, video-file mode, input switching locked while running, and the privacy
// rule (nothing but one small summary leaves the browser). Rep-accuracy rows are deferred.
//
// Chrome's fake webcam becomes unavailable for the WHOLE browser after the first MediaPipe run (a
// bare getUserMedia then fails with NotFoundError even in a new context; it works before) — a
// test-environment limitation recorded in the report. Every row that starts the camera therefore
// runs in its own fresh browser.
import { test } from '@playwright/test'
import { ftable, api, makeAccount, uiLogin, shot, text, FIXTURES } from '../qa.mjs'

const path = (page) => new URL(page.url()).pathname
const count = async (acc) => (await api('/sessions?limit=100', { token: acc.token })).body.total
const BASE = `http://localhost:${process.env.E2E_WEB_PORT ?? '5175'}`

async function freshPage(playwright, acc) {
  const browser = await playwright.chromium.launch({ channel: 'chrome', headless: true,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] })
  const ctx = await browser.newContext({ baseURL: BASE, timezoneId: 'Asia/Karachi', viewport: { width: 1440, height: 900 } })
  const page = await ctx.newPage()
  page.setDefaultTimeout(15_000)
  await uiLogin(page, acc)
  return { page, close: () => browser.close() }
}

async function toLive(page, { sets = 2, reps = 5, exercise = 'squat' } = {}) {
  await page.goto(`/workout/setup?exercise=${exercise}`)
  await page.getByTestId('choice-custom').waitFor()
  await page.waitForTimeout(800)
  await page.getByLabel('Sets', { exact: true }).fill(String(sets))
  await page.getByLabel('Reps per set', { exact: true }).fill(String(reps))
  await page.waitForTimeout(1200)
  await page.getByRole('button', { name: /Start Session/ }).click()
  await page.waitForURL('**/workout/live')
}
const startBtn = (page) => page.getByRole('button', { name: /^Start Workout$/ })
const endBtn = (page) => page.getByRole('button', { name: /End Workout/ })
const liveBadge = (page) => page.locator('span', { hasText: /^\s*LIVE\s*$/ })
async function startTracking(page) {
  const t0 = Date.now()
  await startBtn(page).click()
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.srcObject && v.readyState >= 2 }, null, { timeout: 90_000 })
  const camMs = Date.now() - t0
  await page.getByText('Recording reps').first().waitFor({ timeout: 90_000 })
  return { camMs, readyMs: Date.now() - t0 }
}

test('Live Workout', async ({ page, playwright }) => {
  test.setTimeout(420_000)
  const T = ftable('FT-live', 8, 'Live Workout (without a person on camera)', 'To verify the live page loads with the set target, starts the webcam and pose model, ends once, survives a refresh without saving anything, plays a video file, and sends nothing but the session summary.')
  const acc = await makeAccount({ name: 'Liv Live', mode: 'gym' })
  await uiLogin(page, acc)
  await T.row('Page loads with the set target', 'Setup: Custom 2 × 5 → Start Session', "'Set 1 of 2 · 0 / 5', idle camera, 'Start Workout'", async () => {
    await toLive(page)
    const line = await text(page.getByTestId('set-line'))
    const idle = (await page.getByText(/Camera not started/i).count()) > 0
    await shot(page, 'live-idle')
    return { actual: `"${line}", idle ${idle}`, pass: /Set 1 of 2 · 0 \/ 5/i.test(line) && idle && (await startBtn(page).isVisible()) }
  })

  const reqs = []
  let times = null, tStart = 0, tEnd = 0
  const run1 = await freshPage(playwright, acc)
  const p1 = run1.page
  p1.on('request', (r) => reqs.push({ t: Date.now(), url: r.url(), method: r.method(), body: r.postData() }))
  await T.row('Camera allowed (fake webcam)', 'Start Workout, camera permission granted', "camera + pose model start, 'Recording reps', LIVE badge", async () => {
    await toLive(p1)
    tStart = Date.now()
    times = await startTracking(p1)
    const live = await liveBadge(p1).count()
    await shot(p1, 'live-running')
    return { actual: `camera streaming after ${times.camMs} ms, 'Recording reps' after ${times.readyMs} ms, LIVE badge ${live > 0}`, pass: live > 0 }
  })
  await T.row('Camera start-up time (PER-3: within 3 s)', 'click Start Workout → camera streaming', '≤ 3,000 ms', async () =>
    ({ actual: times ? `camera ${times.camMs} ms (pose model ready + tracking at ${times.readyMs} ms)` : 'not started', pass: !!times && times.camMs <= 3000 }))
  await T.row('No person in view', 'fake webcam shows a test pattern', "'No Body Detected' status", async () => {
    await p1.getByText(/No Body Detected/i).first().waitFor({ timeout: 15_000 })
    return { actual: "'No Body Detected' shown", pass: true }
  })
  await T.row('Input switch locked while running', 'Webcam / Video file buttons during a run', 'both disabled', async () => {
    const a = await p1.getByRole('button', { name: 'Webcam', exact: true }).isDisabled()
    const b = await p1.getByRole('button', { name: 'Video file', exact: true }).isDisabled()
    return { actual: `Webcam disabled ${a}, Video file disabled ${b}`, pass: a && b }
  })
  const before = await count(acc)
  await T.row('Manual End', 'End Workout after ~8 s', '/workout/summary; one session saved (incomplete: no reps)', async () => {
    await p1.waitForTimeout(6000)
    tEnd = Date.now()
    await endBtn(p1).click()
    await p1.waitForURL('**/workout/summary**', { timeout: 20_000 })
    await p1.waitForTimeout(3000)
    const after = await count(acc)
    const last = (await api('/sessions?limit=1', { token: acc.token })).body.items[0]
    await shot(p1, 'summary-after-live')
    return { actual: `${path(p1)}; sessions ${before} → ${after}; saved ${last?.status} / ${last?.outcome}`, pass: path(p1) === '/workout/summary' && after === before + 1 }
  })
  await T.row('Privacy: nothing sent during the workout', 'all requests between Start Workout and End', '0 requests to the API or any other host (MediaPipe files are local)', async () => {
    const during = reqs.filter((r) => r.t > tStart + 50 && r.t < tEnd && !r.url.startsWith('data:') && !r.url.startsWith('blob:'))
    const ext = during.filter((r) => !/^http:\/\/(localhost|127\.0\.0\.1)/.test(r.url))
    const apiCalls = during.filter((r) => r.url.includes('/api/v1/'))
    const files = [...new Set(during.map((r) => r.url.replace(/\?.*/, '').split('/').slice(-2).join('/')))]
    return { actual: `${during.length} requests (${apiCalls.length} API, ${ext.length} external)${files.length ? `: local files ${files.slice(0, 5).join(', ')}` : ''}`, pass: apiCalls.length === 0 && ext.length === 0 }
  })
  await T.row('Privacy: the saved payload', 'POST /sessions/complete body at End', 'one request, a summary only: no landmark / frame / video / image keys, < 10 KB', async () => {
    const posts = reqs.filter((r) => r.method === 'POST' && r.url.includes('/sessions/complete'))
    const body = posts[0]?.body ?? ''
    const keys = []
    const walk = (o, p = '') => { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { keys.push(p + k); walk(v, `${p}${k}.`) } }
    try { walk(JSON.parse(body)) } catch { /* not JSON */ }
    const bad = keys.filter((k) => /landmark|keypoint|frame|video|image|pixel|skeleton|world_coords|angles$/i.test(k))
    return { actual: `${posts.length} POST(s), ${body.length} bytes, ${keys.length} keys, suspicious keys ${bad.length ? bad.join(', ') : 'none'}, data-URL ${/data:(image|video)/.test(body)}`,
      pass: posts.length === 1 && body.length < 10_240 && bad.length === 0 && !/data:(image|video)/.test(body) }
  })
  await run1.close()

  await T.row('Double End = one session', 'start a run, double-click End Workout', 'exactly one new session', async () => {
    const { page: p, close } = await freshPage(playwright, acc)
    try {
      await toLive(p)
      await startTracking(p)
      await p.waitForTimeout(3000)
      const b = await count(acc)
      await endBtn(p).dblclick()
      await p.waitForURL('**/workout/summary**', { timeout: 20_000 })
      await p.waitForTimeout(4000)
      const a = await count(acc)
      return { actual: `sessions ${b} → ${a}`, pass: a === b + 1 }
    } finally { await close() }
  })
  await T.row('Refresh mid-session', 'start a run, reload the page after 4 s', 'back to the idle live page, nothing saved, nothing queued', async () => {
    const { page: p, close } = await freshPage(playwright, acc)
    try {
      await toLive(p)
      await startTracking(p)
      await p.waitForTimeout(4000)
      const b = await count(acc)
      await p.reload()
      await p.waitForTimeout(3000)
      const a = await count(acc)
      const outbox = await p.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('outbox')).map((k) => JSON.parse(localStorage.getItem(k) || '[]').length).reduce((x, y) => x + y, 0))
      const idle = await startBtn(p).isVisible()
      return { actual: `${path(p)}; Start Workout visible ${idle}; sessions ${b} → ${a}; outbox ${outbox}`, pass: path(p) === '/workout/live' && idle && a === b && outbox === 0 }
    } finally { await close() }
  })
  await T.row('Video-file mode', 'Video file → upload a 4 s synthetic clip (no person) → Start Workout', "clip plays; after 5 s 'No person detected in this video…'", async () => {
    await toLive(page)
    await page.getByRole('button', { name: 'Video file', exact: true }).click()
    await page.locator('input[type=file]').setInputFiles(`${FIXTURES}no_person_4s.mp4`)
    await page.getByText(/Clip loaded/).waitFor({ timeout: 15_000 })
    await startBtn(page).click()
    await page.waitForFunction(() => { const v = document.querySelector('video'); return v && !v.paused && v.currentTime > 0.2 }, null, { timeout: 90_000 })
    await page.getByText(/No person detected in this video/).waitFor({ timeout: 20_000 })
    await shot(page, 'live-video-no-person')
    return { actual: "clip playing; 'No person detected in this video. Use a clip of a real person…' shown", pass: true }
  })
  for (const r of ['Rep counting accuracy (good reps counted)', 'Valid vs not counted (partial / bad-form reps)', 'Form-error detection and cues per exercise',
    'Auto-end when the set target is reached', 'Feedback latency (≤ 300 ms p95) on a person', 'Camera angles / distance / lighting']) {
    T.deferred(r, 'needs a person on camera (real recordings)', 'as specified in the engine test plan')
  }
  T.save(); T.assertAll()
})

test('60 s challenge timer', async ({ playwright }) => {
  test.setTimeout(300_000)
  const T = ftable('FT-challenge', 9, 'Athlete 60 s challenge timer', 'To verify the "Max reps in 60 s" countdown starts with tracking, cannot be paused, and ends the session by itself at 0.')
  const acc = await makeAccount({ name: 'Cal Challenge', mode: 'athlete', goal: 'stamina' })
  const { page, close } = await freshPage(playwright, acc)
  const timer = () => text(page.getByText(/Max reps in 60 s/i).first().locator('xpath=following-sibling::p[1]'))
  await T.row('Challenge selected → live page', "Setup (Athlete, push-up): 'Max reps in 60 s' → Start Session", "timer shows '60s' before Start", async () => {
    await page.goto('/workout/setup?exercise=pushup')
    await page.getByTestId('choice-challenge').click()
    await page.waitForTimeout(800)
    await page.getByRole('button', { name: /Start Session/ }).click()
    await page.waitForURL('**/workout/live')
    const t = await timer()
    return { actual: `timer "${t}"`, pass: /^60s$/i.test(t) }
  })
  let t0 = 0
  await T.row('Countdown runs', 'Start Workout, read after ~5 s and ~7 s', 'below 60 s and falling', async () => {
    await startTracking(page)
    t0 = Date.now()
    await page.waitForTimeout(5000)
    const a = await timer()
    await page.waitForTimeout(2000)
    const b = await timer()
    const na = Number(/(\d+)/.exec(a)?.[1]), nb = Number(/(\d+)/.exec(b)?.[1])
    await shot(page, 'live-challenge')
    return { actual: `${a} then ${b}`, pass: na < 60 && nb < na }
  })
  await T.row("Timed challenge can't be paused", 'pause control during the challenge', "'Timed challenge: can't pause'", async () => {
    const n = await page.getByText(/Timed challenge: can't pause/).count()
    return { actual: `${n} notice(s)`, pass: n > 0 }
  })
  const before = await count(acc)
  await T.row('Auto-end at 0', 'wait for the timer', 'summary opens by itself ~60 s after Start; one session saved (source challenge)', async () => {
    await page.waitForURL('**/workout/summary**', { timeout: 120_000 })
    const secs = Math.round((Date.now() - t0) / 1000)
    await page.waitForTimeout(3000)
    const last = (await api('/sessions?limit=1', { token: acc.token })).body.items[0]
    return { actual: `summary ${secs} s after tracking started; sessions ${before} → ${await count(acc)}; source ${last?.source}`, pass: secs >= 54 && secs <= 66 && last?.source === 'challenge' }
  })
  await close()
  T.save(); T.assertAll()
})
