// QA Part D-A — real dataset clips through the REAL Live Workout page (webcam code path).
// Each clip → .y4m (640×480, letterboxed, source fps) → Chrome fake webcam
// (--use-file-for-fake-video-capture) in a FRESH browser process (the fake webcam stops working
// for the whole browser after the first pose-model run). Custom 1 × 50 so the set never ends
// early; End is pressed when the clip has played once. A TEST-ONLY init script (not app code)
// records rep-counter / cue DOM changes, video frame times, pose inference time and long tasks.
// Output: docs/testing/results/part-d/da/raw/<clip>.json  (+ latency runs in dc/raw/)
import { test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { api, makeAccount, uiLogin } from '../qa.mjs'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const RES = `${ROOT}docs/testing/results/part-d/`
const TMP = `${RES}tmp/y4m/`
const MODE = process.env.PARTD_MODE ?? 'accuracy'            // accuracy | latency | switch
const OUT = MODE === 'latency' ? `${RES}dc/raw/` : MODE === 'switch' ? `${RES}da/switch/` : MODE === 'autoend' ? `${RES}da/autoend/` : `${RES}da/raw/`
mkdirSync(TMP, { recursive: true }); mkdirSync(OUT, { recursive: true })
const BASE = `http://localhost:${process.env.E2E_WEB_PORT ?? '5175'}`

const parse = (txt) => { const [h, ...ls] = txt.trim().split(/\r?\n/); const k = h.split(','); return ls.map((l) => Object.fromEntries(l.split(',').map((v, i) => [k[i], v]))) }
const manifest = parse(readFileSync(`${RES}manifest.csv`, 'utf8').replace(/"[^"]*"/g, (m) => m.replace(/,/g, ' ')))
// paths may contain commas / spaces: re-read them properly
const pathOf = Object.fromEntries(readFileSync(`${RES}manifest.csv`, 'utf8').trim().split(/\r?\n/).slice(1).map((l) => {
  const id = l.split(',')[0]
  const m = l.match(/,(?:"([^"]+)"|([^,]+))$/)
  return [id, m[1] ?? m[2]]
}))
const index = JSON.parse(readFileSync(`${ROOT}ml-pipeline/fitness7/bin/index.json`, 'utf8'))
const binOf = (m) => (m.source === 'team' ? index.find((x) => x.id.startsWith(`subject_${m.subject}_`)) : index.find((x) => x.id === m.id))

let clips = manifest
if (process.env.PARTD_FILTER) clips = clips.filter((m) => m.id.includes(process.env.PARTD_FILTER) || m.exercise.includes(process.env.PARTD_FILTER))
if (MODE === 'latency') {
  // one BAD-form clip per exercise at its best view (side; side bend: front) — bad form gives
  // the form errors whose live latency the page measures; 3 repeats × (full | lite model)
  const pick = { squat: 'side', pushup: 'side', dumbbell_bicep_curl: 'side', dumbbell_bent_over_row: 'side', dumbbell_side_bend: 'front' }
  const base = Object.entries(pick).map(([ex, view]) => manifest.find((m) => m.exercise === ex && m.quality === 'bad' && m.view === view && m.source === 'dataset'))
  clips = []
  for (const c of base) for (const model of ['full', 'lite']) for (let r = 1; r <= 3; r++) clips.push({ ...c, run: `${c.id}__${model}__r${r}`, model })
}
if (MODE === 'switch') {
  // wrong exercise, live (X-6a): the user picks `selected` but does the clip's exercise
  const PAIRS = [['squat', 'dumbbell_bicep_curl', 'side'], ['dumbbell_bicep_curl', 'squat', 'side'], ['pushup', 'squat', 'side'],
    ['dumbbell_bent_over_row', 'dumbbell_bicep_curl', 'side'], ['dumbbell_side_bend', 'squat', 'front']]
  clips = []
  for (const subj of ['003', '020']) for (const [selected, done, view] of PAIRS) {
    const c = manifest.find((m) => m.exercise === done && m.quality === 'good' && m.view === view && m.subject === subj)
    if (c) clips.push({ ...c, selected, run: `${c.id}__as_${selected}` })
  }
}
if (MODE === 'autoend') {
  // the set ends by itself at its target (Custom 1 × 5): good-form clips with ≥ 8 reference reps
  clips = ['squat', 'pushup', 'dumbbell_bicep_curl'].map((ex) => manifest.find((m) => m.exercise === ex && m.quality === 'good' && m.view === 'side' && m.subject === '003'))
    .filter(Boolean).map((c) => ({ ...c, target: 5, run: `${c.id}__target5` }))
}
if (process.env.PARTD_LIMIT) clips = clips.slice(0, Number(process.env.PARTD_LIMIT))
if (process.env.PARTD_SKIP_DONE) clips = clips.filter((c) => !existsSync(`${OUT}${c.run ?? c.id}.json`))
// re-run clips whose saved session couldn't be read
if (process.env.PARTD_RERUN_MISSING) clips = clips.filter((c) => { const f = `${OUT}${c.run ?? c.id}.json`; return !existsSync(f) || !JSON.parse(readFileSync(f, 'utf8')).session })

const SET_LABEL = { squat: 'Squat', dumbbell_bicep_curl: 'Bicep', pushup: 'Push-up', dumbbell_bent_over_row: 'Row', dumbbell_side_bend: 'Side Bend' }

// The live page opens the webcam BEFORE the pose model is ready (smoke run: stream at 2.5 s,
// tracking at 14 s), so each clip starts with LEAD_S seconds of its first frame held still — a
// person standing ready — and reference reps are only counted inside the tracked window.
const LEAD_S = 10
function toY4m(src, dst, fps) {
  if (existsSync(dst)) return
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', src, '-vf',
    `scale=w=640:h=480:force_original_aspect_ratio=decrease,pad=640:480:(ow-iw)/2:(oh-ih)/2,fps=${fps},tpad=start_duration=${LEAD_S}:start_mode=clone`,
    '-pix_fmt', 'yuv420p', dst])
}

// TEST-ONLY page instrumentation (runs before any app script)
const INSTRUMENT = () => {
  const qa = (window.__qa = { reps: [], cues: [], infer: [], longtasks: [], debug: [], firstFrame: null, frames: 0, firstPose: null })
  try { new PerformanceObserver((l) => l.getEntries().forEach((e) => qa.longtasks.push([Math.round(e.startTime), Math.round(e.duration)]))).observe({ entryTypes: ['longtask'] }) } catch { /* no longtask */ }
  let P
  Object.defineProperty(window, 'Pose', { configurable: true, get: () => P, set: (v) => {
    P = v
    const send = v.prototype.send
    v.prototype.send = async function (...a) { const t = performance.now(); try { return await send.apply(this, a) } finally { qa.infer.push(+(performance.now() - t).toFixed(1)) } }
    const onRes = v.prototype.onResults
    v.prototype.onResults = function (cb) { return onRes.call(this, (r) => { if (qa.firstPose == null && r?.poseLandmarks) qa.firstPose = performance.now(); return cb(r) }) }
  } })
  let lastRep = null, lastCue = null, video = null
  const snap = () => {
    const sl = document.querySelector('[data-testid=set-line]')?.textContent ?? null
    const lab = [...document.querySelectorAll('p, h3, span')].find((e) => e.childElementCount === 0 && /ai correction tips/i.test(e.textContent))
    const tipsBox = lab ? (lab.nextElementSibling ?? lab.parentElement?.nextElementSibling) : null
    const cue = tipsBox?.textContent?.replace(/\s+/g, ' ').trim() ?? null
    const now = performance.now()
    if (sl !== lastRep) { qa.reps.push([now, sl]); lastRep = sl }
    if (cue !== lastCue) { qa.cues.push([now, cue]); lastCue = cue }
    const v = document.querySelector('video')
    if (v && v !== video && v.requestVideoFrameCallback) {
      video = v
      const tick = (t) => { if (qa.firstFrame == null) qa.firstFrame = t; qa.frames++; v.requestVideoFrameCallback(tick) }
      v.requestVideoFrameCallback(tick)
    }
  }
  new MutationObserver(snap).observe(document, { subtree: true, childList: true, characterData: true })
  setInterval(() => {
    snap()
    const d = [...document.querySelectorAll('div')].map((e) => e.textContent).find((t) => t?.startsWith('DEBUG'))
    if (!d) return
    const g = (re) => (re.exec(d) ?? [])[1]
    // the page's own live latency (same clock as the engine): crossing → joint red / shown / cue,
    // p50/p95 over the last errors, and the tips panel render lag (cue → DOM)
    const lat = /latency \(last (\d+) errors.*?joint ([\d-]+)\/([\d-]+)\s+shown ([\d-]+)\/([\d-]+)\s+cue ([\d-]+)\/([\d-]+)/.exec(d)
    qa.debug.push({ t: Math.round(performance.now()), realFps: Number(g(/real fps=(\d+)/)), model: g(/model=(\w+)/), procP50: Number(g(/p50\/p95=([\d.]+)/)), procP95: Number(g(/p50\/p95=[\d.]+\/([\d.]+)/)),
      renderLag: Number(g(/tips render=(\d+) ms/)), lat: lat ? lat.slice(1).map(Number) : null })
  }, 500)
}

let account
test.beforeAll(async () => { account = await makeAccount({ name: 'Part D Runner', mode: 'gym' }) })
// a FRESH token for every read: the access token lives 60 min and a full pass takes 2 h (the
// first pass lost the saved sessions of every clip after the first hour to a quiet 401)
async function savedSession() {
  const tok = (await api('/auth/login', { method: 'POST', body: { email: account.email, password: account.password } })).body?.access_token
  const last = (await api('/sessions?limit=1', { token: tok })).body?.items?.[0]
  if (!last) throw new Error('saved session not found')
  return (await api(`/sessions/${last.id}`, { token: tok })).body
}

for (const c of clips) {
  const runId = c.run ?? c.id
  test(runId, async ({ playwright }) => {
    const b = binOf(c)
    const srcFps = Number(b?.fps ?? 15)
    const fps = c.source === 'team' ? Math.min(30, Math.round(srcFps)) : Math.round(srcFps)
    const frames = Number(b?.frames ?? 0)
    const durationMs = (frames / srcFps) * 1000 + LEAD_S * 1000
    const y4m = `${TMP}${c.id}_${fps}_lead${LEAD_S}.y4m`
    toY4m(pathOf[c.id], y4m, fps)
    const browser = await playwright.chromium.launch({ channel: 'chrome', headless: true, args: [
      '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${y4m}`,
      '--autoplay-policy=no-user-gesture-required', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] })
    const result = { id: c.id, run: runId, exercise: c.exercise, quality: c.quality, view: c.view, source: c.source, subject: c.subject,
      fps_stream: fps, duration_ms: Math.round(durationMs), lead_ms: LEAD_S * 1000, frames, model_mode: c.model ?? 'auto', selected: c.selected ?? c.exercise }
    try {
      const ctx = await browser.newContext({ baseURL: BASE, timezoneId: 'Asia/Karachi', viewport: { width: 1440, height: 900 } })
      await ctx.addInitScript(INSTRUMENT)
      const page = await ctx.newPage()
      page.setDefaultTimeout(30_000)
      await uiLogin(page, account)
      await page.goto(`/workout/setup?exercise=${c.selected ?? c.exercise}`)
      await page.getByTestId('choice-custom').waitFor()
      await page.getByTestId('choice-custom').getByRole('radio').click().catch(() => {})
      await page.getByLabel('Sets', { exact: true }).fill('1')
      await page.getByLabel('Reps per set', { exact: true }).fill(String(c.target ?? 50))
      await page.waitForTimeout(1200)
      await page.getByRole('button', { name: /Start Session/ }).click()
      await page.waitForURL('**/workout/live')
      await page.goto('/workout/live?debug=1')
      if (c.model === 'lite') {
        // D-C: force the app's own low-fps fallback (full → lite after 2 s below 20 fps) by
        // throttling the CPU — DevTools emulation, no app change
        const cdp = await ctx.newCDPSession(page)
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
        result.cpu_throttle = 6
      }
      const t0 = await page.evaluate(() => performance.now())
      await page.getByRole('button', { name: /^Start Workout$/ }).click()
      await page.getByText('Recording reps').first().waitFor({ timeout: 120_000 })
      const tRec = await page.evaluate(() => performance.now())
      const first = await page.evaluate(() => window.__qa.firstFrame)
      result.start_click_ms = t0
      result.recording_ms = tRec
      result.stream_first_frame_ms = first
      if (c.target) {
        // auto-end: no End click — wait for the set to finish by itself
        await page.getByText(/Set 1 complete/).first().waitFor({ timeout: durationMs + 60_000 }).catch(() => {})
        result.set_complete_ms = await page.evaluate(() => performance.now())
        const auto = await page.waitForURL('**/workout/summary**', { timeout: 20_000 }).then(() => true).catch(() => false)
        result.auto_ended = auto
        result.summary_ms = await page.evaluate(() => performance.now())
        await page.waitForTimeout(2500)
        result.qa = await page.evaluate(() => window.__qa)
        result.session = await savedSession()
        await ctx.close()
        return
      }
      // play the clip once, then End (the fake webcam loops the file)
      await page.waitForFunction(([d]) => window.__qa.firstFrame != null && performance.now() - window.__qa.firstFrame >= d + 400, [durationMs], { timeout: durationMs + 120_000, polling: 200 })
      result.end_click_ms = await page.evaluate(() => performance.now())
      await page.getByRole('button', { name: /End Workout/ }).click()
      await page.waitForURL('**/workout/summary**', { timeout: 30_000 })
      await page.waitForTimeout(2500)
      result.qa = await page.evaluate(() => window.__qa)
      result.session = await savedSession()
      await ctx.close()
    } catch (e) {
      result.error = String(e?.message ?? e).split('\n')[0]
    } finally {
      await browser.close()
      writeFileSync(`${OUT}${runId}.json`, JSON.stringify(result))
      if (MODE !== 'latency' || runId.endsWith('lite__r3')) { try { unlinkSync(y4m) } catch { /* in use */ } }
    }
    if (result.error) throw new Error(result.error)
  })
}
