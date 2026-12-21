// Screenshots for the report: Injury Risk (with data / empty) and AI Coach (conversation /
// suggested questions). The sample account's sessions are REAL saved records from Part D
// (the live app's own output on Mendeley dataset clips, docs/testing/results/part-d/da/raw),
// re-dated into the last 14 days and saved through POST /sessions/complete.
import { test } from '@playwright/test'
import { readFileSync, mkdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { makeAccount, uiLogin, save } from '../qa.mjs'

const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

const OUT = `${ROOT}docs/testing/results/screenshots/ui/`
mkdirSync(OUT, { recursive: true })
const RAW = `${ROOT}docs/testing/results/part-d/da/raw/`
// [clip, days ago] — the newest one is the coach's "last session"
const CLIPS = [
  ['subject_003_squat_good_front', 12], ['subject_003_back_good_side', 11], ['subject_022_push_up_good_front', 9],
  ['subject_003_squat_good_side', 5], ['subject_022_back_bad_diagonal', 4], ['subject_003_bicep_curl_bad_diagonal', 2],
  ['subject_020_push_up_bad_side', 1], ['subject_023_squat_bad_front', 0.1],
]
const REP_KEYS = ['rep_number', 'valid', 'rejected_reason', 'accuracy_score', 'duration_ms', 'key_metric', 'side', 'errors', 'extra']
const ERR_KEYS = ['key', 'first_ms', 'peak_severity', 'duration_ms']
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined && o[k] !== null).map((k) => [k, o[k]]))

function asRecord(clip, daysAgo) {
  const s = JSON.parse(readFileSync(`${RAW}${clip}.json`, 'utf8')).session
  const dur = Date.parse(s.ended_at) - Date.parse(s.started_at)
  const end = Date.now() - daysAgo * 24 * 3600 * 1000
  return {
    client_session_id: randomUUID(), started_at: new Date(end - dur).toISOString(), ended_at: new Date(end).toISOString(),
    timezone: 'Asia/Karachi', duration_seconds: s.duration_seconds, active_seconds: s.active_seconds, mode: 'gym',
    exercise_type: s.exercise_type, camera_view: s.camera_view, reps_valid: s.reps_valid, reps_rejected: s.reps_rejected,
    rejected_reasons: s.rejected_reasons, accuracy_avg: s.accuracy_avg, accuracy_best_rep: s.accuracy_best_rep,
    reps: s.reps.map((r) => ({ ...pick(r, REP_KEYS), errors: (r.errors ?? []).map((e) => pick(e, ERR_KEYS)) })),
    error_counts: s.error_counts, mismatch_episodes: s.mismatch_episodes ?? [], outcome: s.outcome, outcome_reason: s.outcome_reason,
    app_version: 'screens',
  }
}

test('Injury Risk + AI Coach screenshots', async ({ page }) => {
  // empty state: a new account
  const fresh = await makeAccount({ name: 'Noor Newcomer' })
  await uiLogin(page, fresh)
  await page.goto('/injury')
  await page.getByText('Complete a workout to see your injury risk').waitFor()
  await page.waitForTimeout(600)
  await page.screenshot({ path: `${OUT}injury-empty.png` })

  // with data
  const acc = await makeAccount({ name: 'Sara Khan' })
  for (const [clip, d] of CLIPS) {
    const r = await save(acc, asRecord(clip, d))
    if (r.status >= 300) throw new Error(`${clip}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`)
  }
  await uiLogin(page, acc)
  await page.goto('/injury')
  await page.getByText(/Based on \d+ sessions? in the last 14 days/).waitFor()
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${OUT}injury-data.png` })
  await page.screenshot({ path: `${OUT}injury-data-full.png`, fullPage: true })

  // coach: suggested questions (fresh chat), then a short conversation
  await page.goto('/coach')
  await page.getByRole('button', { name: 'Why was my rep not counted?' }).waitFor()
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${OUT}coach-suggestions.png` })
  await page.getByRole('button', { name: 'Why was my rep not counted?' }).click()
  await page.getByText(/In your last .* session/).waitFor()
  await page.getByRole('button', { name: 'What does knee valgus mean?' }).click()
  await page.getByText(/collapse inwards/).waitFor()
  await page.locator('#coach-chat').evaluate((el) => el.scrollIntoView({ block: 'end' }))
  await page.waitForTimeout(800)
  await page.screenshot({ path: `${OUT}coach-conversation.png` })
})
