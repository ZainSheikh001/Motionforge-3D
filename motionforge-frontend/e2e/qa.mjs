// E2E QA helpers: one Functional Testing table per feature. Each row runs a real UI step and
// records what actually happened (text on screen, URL, API response) and Pass / Fail; the
// table is written to docs/testing/results/raw/e2e/<key>.json when the spec ends.
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { expect } from '@playwright/test'

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
export const RAW = `${ROOT}docs/testing/results/raw/e2e/`
export const SHOTS = `${ROOT}docs/testing/results/screenshots/e2e/`
export const API = `http://127.0.0.1:${process.env.E2E_API_PORT ?? '8010'}/api/v1`
export const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url))
mkdirSync(RAW, { recursive: true })
mkdirSync(SHOTS, { recursive: true })

export function ftable(key, number, feature, objective) {
  const data = { key, layer: 'e2e', level: 'functional', number, title: `Functional Testing ${number}: ${feature}`, objective, rows: [] }
  let no = 0
  return {
    data,
    /** run(page?) → { actual, pass } | throws (recorded as Fail with the error) */
    async row(name, attr, expected, run) {
      no += 1
      let actual, pass
      try { ({ actual, pass } = await run()) } catch (e) { actual = `error: ${String(e?.message ?? e).split('\n')[0].slice(0, 160)}`; pass = false }
      data.rows.push({ no, name, attr, expected, actual: typeof actual === 'string' ? actual : JSON.stringify(actual), result: pass ? 'Pass' : 'Fail' })
      return pass
    },
    deferred(name, attr, expected) {
      no += 1
      data.rows.push({ no, name, attr, expected, actual: 'Deferred – engine accuracy testing in a later phase', result: 'Deferred' })
    },
    save() { writeFileSync(`${RAW}${key}.json`, JSON.stringify({ file: key, layer: 'e2e', generated: new Date().toISOString(), tables: [data] }, null, 1)) },
    assertAll() { const bad = data.rows.filter((r) => r.result === 'Fail'); expect(bad.map((r) => `#${r.no} ${r.name}: ${r.actual}`)).toEqual([]) },
  }
}

const json = (r) => r.json().catch(() => null)
export async function api(path, { method = 'GET', token, body } = {}) {
  const r = await fetch(`${API}${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined })
  return { status: r.status, body: await json(r) }
}

let n = 0
export const uniqueEmail = (tag = 'e2e') => `${tag}.${Date.now().toString(36)}${(n++).toString(36)}@example.com`

/** A finished account (registered + onboarded through the API). Returns { email, password, token, user }. */
export async function makeAccount({ name = 'Erin Tester', mode = 'gym', goal = 'strength', days = 4, level = 'beginner', onboarded = true } = {}) {
  const email = uniqueEmail()
  const password = 'Secret#2026'
  const reg = await api('/auth/register', { method: 'POST', body: { email, password, full_name: name } })
  const token = reg.body.access_token
  if (onboarded) {
    await api('/profile/me', { method: 'POST', token, body: { full_name: name, age: 25, height_cm: 175, weight_kg: 70, fitness_level: level } })
    await api('/profile/me/mode', { method: 'PATCH', token, body: { preferred_mode: mode } })
    await api('/profile/me/preferences', { method: 'PATCH', token, body: { workout_goal: goal, days_per_week: days, fitness_level: level } })
    await api('/auth/onboarding-step', { method: 'PUT', token, body: { step: 'completed' } })
  }
  return { email, password, token, user: reg.body.user }
}

/** Log in through the real login form. */
export async function uiLogin(page, acc) {
  await page.goto('/login')
  await page.evaluate(() => localStorage.clear())
  await page.goto('/login')
  await page.locator('input[type=email]').fill(acc.email)
  await page.locator('input[type=password]').first().fill(acc.password)
  await page.keyboard.press('Enter')
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 })
}

/** A realistic session record (what LiveWorkoutPage.handleEnd builds) for seeding through the API. */
export function record({ minutesAgo = 30, exercise = 'squat', valid = 8, acc = 92, rejected = 0, mode = 'gym', outcome = 'completed', active = 60, ...extra } = {}) {
  const start = new Date(Date.now() - minutesAgo * 60_000)
  const reps = [
    ...Array.from({ length: valid }, (_, i) => ({ rep_number: i + 1, valid: true, accuracy_score: acc, duration_ms: 1900, key_metric: 95, side: 'body', errors: [] })),
    ...Array.from({ length: rejected }, () => ({ rep_number: null, valid: false, rejected_reason: 'partial_range', accuracy_score: 45, duration_ms: 1400, key_metric: 121, side: 'body', errors: [] })),
  ]
  const score = reps.length ? Math.round((reps.reduce((a, r) => a + Math.min(r.accuracy_score, r.valid ? 100 : 50), 0) / reps.length) * 10) / 10 : null
  return {
    client_session_id: crypto.randomUUID(), started_at: start.toISOString(), ended_at: new Date(start.getTime() + 180_000).toISOString(),
    timezone: 'Asia/Karachi', duration_seconds: 180, active_seconds: active, mode, exercise_type: exercise, camera_view: 'side', plan: null,
    reps_valid: valid, reps_rejected: rejected, rejected_reasons: rejected ? { partial_range: rejected } : {}, accuracy_avg: score,
    accuracy_best_rep: reps.length ? Math.max(...reps.map((r) => r.accuracy_score)) : null, reps, error_counts: {}, mismatch_episodes: [],
    injury: null, app_version: 'e2e', outcome, ...extra,
  }
}
export const save = (acc, rec) => api('/sessions/complete', { method: 'POST', token: acc.token, body: rec })

export const shot = (page, name) => page.screenshot({ path: `${SHOTS}${name}.png`, fullPage: true })
export const text = async (loc) => ((await loc.first().innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim()
