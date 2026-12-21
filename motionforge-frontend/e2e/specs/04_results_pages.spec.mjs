// Functional Testing — Session Summary, My Plan, Analytics, Gamification, History, Privacy, and
// non-functional checks (responsive, reduced motion, load time, accessibility basics).
// Sessions are created through the API with realistic records (no camera needed for these pages).
import { test } from '@playwright/test'
import { ftable, api, makeAccount, uiLogin, record, save, shot, text } from '../qa.mjs'

const path = (page) => new URL(page.url()).pathname
const khiToday = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Karachi' }))

test('Session Summary', async ({ page }) => {
  const T = ftable('FT-summary', 11, 'Session Summary', 'To verify the summary shows the saved record: headline per outcome, valid / not-counted reps with reasons, the XP breakdown from the backend, the set result with "Start Set 2" / "All sets done", and confetti only on a celebration.')
  const acc = await makeAccount({ name: 'Sue Summary' })
  await uiLogin(page, acc)
  const open = async (rec) => {
    const r = await save(acc, rec)
    await page.goto(`/workout/summary?id=${r.body.id}`)
    await page.locator('[data-outcome]').waitFor({ timeout: 20_000 })
    await page.waitForTimeout(1500)
    return r.body
  }
  const view = async () => ({
    outcome: await page.locator('[data-outcome]').getAttribute('data-outcome'),
    headline: await text(page.locator('h1')),
    score: await text(page.getByTestId('score')),
    confetti: await page.getByTestId('confetti').count(),
  })
  const gid = crypto.randomUUID()
  const tgt = { sets: 3, reps: 8, rest_s: 90 }
  let s1
  await T.row('Completed, good score, set 1 of 3', '8 valid at 95 %, custom 3 × 8, set 1 reached', "outcome completed, score 95, '8 valid', '0 not counted', 'Start Set 2'; confetti only if this session levelled up", async () => {
    s1 = await open(record({ minutesAgo: 50, valid: 8, acc: 95, target: tgt, set_number: 1, target_reached: true, source: 'custom', group_id: gid }))
    const v = await view()
    const valid = await text(page.getByText(/\d+ valid$/).first())
    const nc = await text(page.getByText(/not counted$/).first())
    const next = await text(page.getByTestId('start-next-set'))
    await shot(page, 'summary-completed')
    return { actual: `${v.outcome}, "${v.headline}", score ${v.score}, "${valid}", "${nc}", button "${next}", confetti ${v.confetti} (levelled up ${!!s1.gamification_events?.leveled_up})`,
      pass: v.outcome === 'completed' && /95/.test(v.score) && valid === '8 valid' && nc === '0 not counted' && /Start Set 2/i.test(next) && (v.confetti > 0) === !!s1.gamification_events?.leveled_up }
  })
  await T.row('XP breakdown = backend award', 'xp card vs gamification_events of the save response', 'headline +N XP = xp_earned; parts add up to it', async () => {
    const ev = s1.gamification_events
    const t = await text(page.getByTestId('xp-card'))
    const parts = [...t.matchAll(/(Base|Reps ≥ 90%|Clean set|Perfect session) \+?(\d+)/g)].reduce((a, m) => a + Number(m[2]), 0)
    return { actual: `"${t.slice(0, 140)}"; parts sum ${parts}; backend xp_earned ${ev.xp_earned}`, pass: t.includes(`+${ev.xp_earned} XP`) && parts === ev.xp_earned }
  })
  await save(acc, record({ minutesAgo: 45, valid: 8, acc: 95, target: tgt, set_number: 2, target_reached: true, source: 'custom', group_id: gid }))
  await T.row('Last set done', 'set 3 of 3 reached (sets 1 and 2 saved)', "'All 3 sets done', confetti shown", async () => {
    await open(record({ minutesAgo: 40, valid: 8, acc: 95, target: tgt, set_number: 3, target_reached: true, source: 'custom', group_id: gid }))
    const sr = await text(page.getByTestId('set-result'))
    const v = await view()
    await shot(page, 'summary-all-sets')
    return { actual: `"${sr.slice(0, 80)}", confetti ${v.confetti}`, pass: /All 3 sets done/i.test(sr) && v.confetti > 0 }
  })
  await T.row('Ended early → repeat the set', 'set 1 of 3 with 5 / 8 valid (target not reached)', "'Repeat Set 1'", async () => {
    await open(record({ minutesAgo: 35, valid: 5, acc: 90, target: { sets: 3, reps: 8, rest_s: 90 }, set_number: 1, target_reached: false, source: 'custom', group_id: crypto.randomUUID(), exercise: 'pushup' }))
    const next = await text(page.getByTestId('start-next-set'))
    return { actual: `button "${next}"`, pass: /Repeat Set 1/i.test(next) }
  })
  await T.row('Completed with a low score', '3 valid at 55 % + 3 rejected (partial range)', "'keep practising' headline, Poor, advice card, reasons listed, no confetti", async () => {
    await open(record({ minutesAgo: 30, exercise: 'dumbbell_bicep_curl', valid: 3, acc: 55, rejected: 3 }))
    const v = await view()
    const advice = await page.getByTestId('advice').count()
    const reasons = await text(page.getByTestId('reasons'))
    await shot(page, 'summary-low-score')
    return { actual: `${v.outcome}, "${v.headline}", score ${v.score}, advice ${advice}, reasons "${reasons.slice(0, 60)}", confetti ${v.confetti}`,
      pass: v.outcome === 'completed' && /keep practising/i.test(v.headline) && advice > 0 && /3/.test(reasons) && v.confetti === 0 }
  })
  await T.row('Needs work (0 valid reps)', '0 valid, 5 rejected', "outcome needs_work, 'No XP: no valid reps this session'", async () => {
    await open(record({ minutesAgo: 25, valid: 0, rejected: 5, outcome: 'needs_work' }))
    const v = await view()
    const xp = await text(page.getByTestId('xp-card'))
    return { actual: `${v.outcome}, "${v.headline}", xp "${xp.slice(0, 60)}"`, pass: v.outcome === 'needs_work' && /No XP: no valid reps/.test(xp) }
  })
  await T.row('Too short', '12 s active, 2 valid', "outcome too_short, 'No score'", async () => {
    await open(record({ minutesAgo: 20, valid: 2, active: 12, outcome: 'too_short' }))
    const v = await view()
    return { actual: `${v.outcome}, "${v.headline}", score "${v.score}"`, pass: v.outcome === 'too_short' && /No score/i.test(v.score) }
  })
  T.save(); T.assertAll()
})

test('My Plan', async ({ page }) => {
  const T = ftable('FT-plan', 12, 'My Plan', 'To verify the plan page shows Day / Week / Month views with only selectable exercises, and that a planned exercise shows "2 / 3 sets" after two plan sets (custom sets never count).')
  const acc = await makeAccount({ name: 'Pam Plan', mode: 'gym', goal: 'strength', days: 4, level: 'intermediate' })
  await uiLogin(page, acc)
  await T.row('Views', 'open /workout-plan', 'Day, Week and Month tabs', async () => {
    await page.goto('/workout-plan')
    await page.waitForTimeout(1500)
    const tabs = []
    for (const t of ['Day', 'Week', 'Month']) if (await page.getByRole('button', { name: t, exact: true }).or(page.getByRole('tab', { name: t, exact: true })).count()) tabs.push(t)
    await shot(page, 'plan-day')
    return { actual: tabs.join(', '), pass: tabs.length === 3 }
  })
  await T.row('Only selectable exercises', 'Week and Month views', 'no Deadlift / Hip Thrust anywhere', async () => {
    const seen = []
    for (const t of ['Week', 'Month']) {
      await page.getByRole('button', { name: t, exact: true }).or(page.getByRole('tab', { name: t, exact: true })).first().click()
      await page.waitForTimeout(800)
      seen.push(await page.getByText(/Deadlift|Hip Thrust/).count())
    }
    return { actual: `hidden-exercise mentions per view ${seen.join(' / ')}`, pass: seen.every((n) => n === 0) }
  })
  // two of three plan sets (intermediate week 1 = 3 × 12) on the latest workout day of this week
  // (4 days: Mon upper, Tue lower, Thu upper, Fri lower)
  const now = khiToday()
  let back = 1
  while (back <= now.getDay() && ![1, 2, 4, 5].includes(now.getDay() - back)) back++
  if (back > now.getDay()) back = 0
  const day = new Date(now.getTime() - back * 86_400_000)
  const ex = { 1: 'dumbbell_bicep_curl', 2: 'squat', 4: 'dumbbell_bicep_curl', 5: 'squat' }[day.getDay()] ?? 'squat'
  const at = (h) => { const x = new Date(day); x.setHours(h, 0, 0, 0); return Math.round((Date.now() - x.getTime()) / 60000) }
  const gid = crypto.randomUUID()
  const tgt = { sets: 3, reps: 12, rest_s: 90 }
  const base = Math.max(at(10), 30)
  await save(acc, record({ minutesAgo: base, exercise: ex, valid: 12, target: tgt, set_number: 1, target_reached: true, source: 'plan', group_id: gid }))
  await save(acc, record({ minutesAgo: base - 5, exercise: ex, valid: 12, target: tgt, set_number: 2, target_reached: true, source: 'plan', group_id: gid }))
  await save(acc, record({ minutesAgo: base - 10, exercise: ex, valid: 12, target: { sets: 1, reps: 12, rest_s: 90 }, set_number: 1, target_reached: true, source: 'custom', group_id: crypto.randomUUID() }))
  await T.row("'2 / 3 sets' after two plan sets", `${day.toDateString()}: ${ex} plan sets 1–2 of 3 reached + 1 custom set`, "'2 / 3 sets' for that exercise (custom not counted)", async () => {
    await page.goto('/workout-plan')
    await page.getByRole('button', { name: 'Week', exact: true }).or(page.getByRole('tab', { name: 'Week', exact: true })).first().click()
    await page.waitForTimeout(2000)
    const n = await page.getByText(/2 \/ 3 sets/).count()
    const any = await page.getByText(/\d \/ 3 sets/).allInnerTexts()
    await shot(page, 'plan-week-sets')
    return { actual: `"2 / 3 sets" ×${n}; set labels [${any.join(', ')}]`, pass: n > 0 && !any.some((t) => /3 \/ 3/.test(t)) }
  })
  await T.row('Plan follows the saved profile on a new browser', 'account saved as Beginner, 5 days/week (e.g. set on another device); log in on a fresh browser → My Plan', "plan chips 'Level: Beginner', 'Days/Week: 5 days' (same as GET /profile/me)", async () => {
    const b = await makeAccount({ name: 'Ben Beginner', mode: 'gym', goal: 'strength', days: 5, level: 'beginner' })
    await uiLogin(page, b)
    await page.goto('/workout-plan')
    await page.waitForTimeout(1500)
    const chips = await text(page.getByText(/Days\/Week:/).first().locator('xpath=../..'))   // the whole chip row
    const prof = (await api('/profile/me', { token: b.token })).body
    await shot(page, 'plan-new-browser')
    await uiLogin(page, acc)
    return { actual: `page: "${chips.slice(0, 120)}"; API: ${prof.fitness_level}, ${prof.days_per_week} days`, pass: /Beginner/i.test(chips) && /5 days/i.test(chips) }
  })
  await T.row('Plan adherence card', 'Analytics → This Week\'s Plan Adherence', 'that day partial (not full)', async () => {
    await page.goto('/analytics')
    await page.getByText(/Plan Adherence/).first().waitFor()
    await page.waitForTimeout(1500)
    const card = await text(page.getByText(/Plan Adherence/).first().locator('xpath=ancestor::div[contains(@class,"rounded")][1]'))
    return { actual: `"${card.slice(0, 160)}"`, pass: /Partial/i.test(card) }
  })
  T.save(); T.assertAll()
})

test('Analytics', async ({ page }) => {
  const T = ftable('FT-analytics', 13, 'Performance and detailed analytics', 'To verify the analytics totals equal the backend, the Day / Week / Month tabs and Gym / Athlete filter work, and the exercise breakdown and most common errors reflect the saved sessions.')
  const acc = await makeAccount({ name: 'Ann Analytics', mode: 'gym' })
  await uiLogin(page, acc)
  await save(acc, record({ minutesAgo: 120, valid: 10, acc: 90, rejected: 2, error_counts: { knee_valgus: 3 }, reps: undefined }))
  const rk = record({ minutesAgo: 90, exercise: 'pushup', valid: 8, acc: 80 })
  rk.reps[0].errors = [{ key: 'hip_sag', first_ms: 300, peak_severity: 40, duration_ms: 400 }]
  rk.reps[1].errors = [{ key: 'hip_sag', first_ms: 300, peak_severity: 40, duration_ms: 400 }]
  rk.error_counts = { hip_sag: 2 }
  await save(acc, rk)
  await save(acc, record({ minutesAgo: 60, exercise: 'pushup', valid: 6, acc: 85, mode: 'athlete' }))
  const wk = (await api('/analytics/progress?period=week&tz=Asia/Karachi', { token: acc.token })).body.totals
  const kpi = async (label) => text(page.locator('p', { hasText: new RegExp(`^${label}$`, 'i') }).locator('xpath=preceding-sibling::p[1]'))
  await T.row('Week totals = backend', 'Week tab; GET /analytics/progress?period=week', `${wk.sessions} sessions, ${wk.accuracy}%, ${wk.valid_reps} valid reps`, async () => {
    await page.goto('/analytics')
    await page.getByRole('button', { name: 'Week', exact: true }).or(page.getByRole('tab', { name: 'Week', exact: true })).first().click()
    await page.waitForTimeout(2000)
    const got = { acc: await kpi('Accuracy'), valid: await kpi('Valid Reps') }
    await shot(page, 'analytics-week')
    return { actual: got, pass: got.acc === `${wk.accuracy}%` && got.valid === String(wk.valid_reps) }
  })
  await T.row('Mode filter Athlete', 'Mode: Athlete', '1 session, 6 valid reps (the Athlete push-ups only)', async () => {
    await page.getByRole('button', { name: 'Athlete', exact: true }).or(page.getByRole('tab', { name: 'Athlete', exact: true })).first().click()
    await page.waitForTimeout(2000)
    return { actual: { valid: await kpi('Valid Reps') }, pass: (await kpi('Valid Reps')) === '6' }
  })
  await T.row('Day / Month tabs', 'Day, then Month', 'KPIs reload for each period (Day includes today\'s sessions)', async () => {
    await page.getByRole('button', { name: 'All', exact: true }).or(page.getByRole('tab', { name: 'All', exact: true })).first().click()
    const out = {}
    for (const t of ['Day', 'Month']) {
      await page.getByRole('button', { name: t, exact: true }).or(page.getByRole('tab', { name: t, exact: true })).first().click()
      await page.waitForTimeout(1800)
      out[t] = await kpi('Valid Reps')
    }
    const dayApi = (await api('/analytics/progress?period=day&tz=Asia/Karachi', { token: acc.token })).body.totals.valid_reps
    const monApi = (await api('/analytics/progress?period=month&tz=Asia/Karachi', { token: acc.token })).body.totals.valid_reps
    return { actual: `${JSON.stringify(out)} (API day ${dayApi}, month ${monApi})`, pass: out.Day === String(dayApi) && out.Month === String(monApi) }
  })
  await T.row('Exercise breakdown', 'Exercise Breakdown card', 'Squat and Push-up rows', async () => {
    const card = await text(page.getByText(/Exercise Breakdown/).first().locator('xpath=ancestor::div[contains(@class,"rounded")][1]'))
    return { actual: `"${card.slice(0, 140)}"`, pass: /Squat/i.test(card) && /Push-up/i.test(card) }
  })
  await T.row('Most common errors', 'Detailed analytics', "'Hip sag' and 'Knee valgus' listed", async () => {
    await page.goto('/analytics/detailed')
    await page.getByText(/Most Common Errors/).first().waitFor()
    await page.waitForTimeout(2000)
    const card = await text(page.getByText(/Most Common Errors/).first().locator('xpath=ancestor::div[contains(@class,"rounded")][1]'))
    await shot(page, 'analytics-detailed')
    return { actual: `"${card.slice(0, 160)}"`, pass: /Hip sag/i.test(card) && /Knee valgus/i.test(card) }
  })
  T.save(); T.assertAll()
})

test('Gamification and leaderboard', async ({ page }) => {
  const T = ftable('FT-gamification', 14, 'Gamification, badges, challenges and leaderboard', 'To verify the level card and Next Goal show the backend numbers, badges and challenges are listed with progress, and the leaderboard privacy toggle persists and hides the user from others.')
  const acc = await makeAccount({ name: 'Gus Gamer' })
  const other = await makeAccount({ name: 'Olga Other' })
  for (let i = 0; i < 3; i++) await save(acc, record({ minutesAgo: 100 - i * 10, valid: 8, acc: 92, error_counts: { hip_sag: 1 } }))
  await save(other, record({ minutesAgo: 50, valid: 6, acc: 90 }))
  await uiLogin(page, acc)
  const me = (await api('/gamification/me?tz=Asia/Karachi', { token: acc.token })).body
  await T.row('Level card = backend', 'GET /gamification/me', `Level ${me.level}, "${me.xp_into_level} / ${me.xp_level_span} XP", total ${me.xp_points}`, async () => {
    await page.goto('/gamification')
    await page.getByTestId('level-card').waitFor()
    await page.waitForTimeout(1500)
    const card = await text(page.getByTestId('level-card'))
    const total = await text(page.getByTestId('xp-total'))
    await shot(page, 'gamification')
    return { actual: `"${card.slice(0, 120)}"; XP box "${total}"`, pass: card.includes(`${me.xp_into_level.toLocaleString('en-US')} / ${me.xp_level_span.toLocaleString('en-US')} XP`) && total.replace(/,/g, '').includes(String(me.xp_points)) }
  })
  await T.row('Next Goal = backend', 'next_goal.message', `"${(me.next_goal?.message ?? '').slice(0, 60)}…"`, async () => {
    const t = await text(page.getByTestId('next-goal-message'))
    return { actual: `"${t.slice(0, 120)}"`, pass: t === (me.next_goal?.message ?? me.suggestion_message) }
  })
  await T.row('Challenges listed', 'Active Challenges', '3 challenge cards with progress', async () => {
    const n = await page.getByTestId('challenge').count()
    return { actual: `${n} challenge card(s)`, pass: n === 3 }
  })
  await T.row('Badges page', '/gamification/badges', `${me.badges_earned} earned, ${me.badges_total - me.badges_earned} locked (of ${me.badges_total})`, async () => {
    await page.goto('/gamification/badges')
    await page.getByTestId('badge-count').waitFor()
    const t = await text(page.getByTestId('badge-count'))
    await shot(page, 'badges')
    const e = Number(/(\d+) Earned/i.exec(t)?.[1]), l = Number(/(\d+) Locked/i.exec(t)?.[1])
    return { actual: `"${t}"`, pass: e === me.badges_earned && e + l === me.badges_total }
  })
  await T.row('Leaderboard tabs', 'This Week / This Month / All Time', 'each tab loads and shows your rank', async () => {
    await page.goto('/gamification/leaderboard')
    await page.getByTestId('rank-card').waitFor()
    const out = []
    for (const t of ['This Week', 'This Month', 'All Time']) {
      await page.getByRole('button', { name: t, exact: true }).or(page.getByRole('tab', { name: t, exact: true })).first().click()
      await page.waitForTimeout(1200)
      out.push(`${t}: ${await text(page.getByTestId('my-rank'))}`)
    }
    return { actual: out.join('; '), pass: out.every((s) => /#?\d/.test(s.split(': ')[1])) }
  })
  await T.row('Hide from leaderboard persists', "toggle 'Show on leaderboard' off, reload", 'still off after reload; API show_on_leaderboard false', async () => {
    await page.getByRole('switch').click()
    await page.waitForTimeout(1500)
    await page.reload()
    await page.getByRole('switch').waitFor()
    await page.waitForTimeout(1000)
    const checked = await page.getByRole('switch').getAttribute('aria-checked')
    const au = (await api('/auth/me', { token: acc.token })).body.show_on_leaderboard
    return { actual: `switch aria-checked ${checked}; API ${au}`, pass: checked === 'false' && au === false }
  })
  await T.row('Hidden user not visible to others', "other user's All Time leaderboard", "no 'Gus G.' row", async () => {
    const lb = (await api('/gamification/leaderboard?period=all', { token: other.token })).body
    const names = lb.rows.map((r) => r.display_name)
    return { actual: `[${names.join(', ')}]`, pass: !names.includes('Gus G.') }
  })
  T.save(); T.assertAll()
})

test('History', async ({ page }) => {
  const T = ftable('FT-history', 15, 'Session History', 'To verify History lists every saved session with its mode and local time, and deleting a session (with confirmation) removes it and takes back its XP.')
  const acc = await makeAccount({ name: 'Hal History' })
  await uiLogin(page, acc)
  const fixed = record({ minutesAgo: 0, valid: 8, acc: 92 })
  const d = new Date(Date.now() - 2 * 86_400_000)
  const utc = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 19, 30))   // 00:30 next day in Karachi
  fixed.started_at = utc.toISOString(); fixed.ended_at = new Date(utc.getTime() + 180_000).toISOString()
  await save(acc, fixed)
  await save(acc, record({ minutesAgo: 30, exercise: 'pushup', valid: 6, acc: 85, mode: 'athlete', athlete_metrics: { reps_per_min: 6, consistency_pct: 100 } }))
  await save(acc, record({ minutesAgo: 20, valid: 0, rejected: 4, outcome: 'needs_work' }))
  const khiTime = utc.toLocaleTimeString('en-US', { timeZone: 'Asia/Karachi', hour: 'numeric', minute: '2-digit' })
  await T.row('All sessions listed', '3 saved (1 incomplete)', '3 rows; incomplete one labelled', async () => {
    await page.goto('/analytics/history')
    await page.getByRole('button', { name: 'Delete session' }).first().waitFor()
    await page.waitForTimeout(1200)
    const n = await page.getByRole('button', { name: 'Delete session' }).count()
    await shot(page, 'history')
    return { actual: `${n} rows`, pass: n === 3 }
  })
  await T.row('Mode shown', 'Gym and Athlete sessions', "rows show '· Gym' and '· Athlete'", async () => {
    const g = await page.getByText(/· Gym/).count(), a = await page.getByText(/· Athlete/).count()
    return { actual: `Gym ${g}, Athlete ${a}`, pass: g > 0 && a > 0 }
  })
  await T.row('Local time (Asia/Karachi)', `started ${utc.toISOString()} (UTC)`, `shown as ${khiTime} local`, async () => {
    const n = await page.getByText(new RegExp(khiTime.replace(' ', '\\s?'), 'i')).count()
    return { actual: n ? `"${khiTime}" shown` : `not found; rows: ${(await page.locator('p.text-mf-muted.text-xs').allInnerTexts()).slice(0, 3).join(' | ')}`, pass: n > 0 }
  })
  const xpBefore = (await api('/gamification/me?tz=Asia/Karachi', { token: acc.token })).body.xp_points
  const target = (await api('/sessions?limit=10', { token: acc.token })).body.items[1]
  const earned = (await api(`/sessions/${target.id}`, { token: acc.token })).body.gamification_events?.total_xp_earned ?? 0
  await T.row('Delete with confirmation', `2nd row (${target.exercise_type}, earned ${earned} XP) → "Delete this session?" → Delete`, `row removed; XP reduced by ${earned}`, async () => {
    await page.getByRole('button', { name: 'Delete session' }).nth(1).click()
    await page.getByText(/Delete this session\?/).waitFor()
    await page.getByRole('button', { name: /^Delete$/ }).click()
    await page.waitForTimeout(2500)
    const n = await page.getByRole('button', { name: 'Delete session' }).count()
    const xpAfter = (await api('/gamification/me?tz=Asia/Karachi', { token: acc.token })).body.xp_points
    const total = (await api('/sessions', { token: acc.token })).body.total
    return { actual: `rows ${n}, API sessions ${total}, XP ${xpBefore} → ${xpAfter}`, pass: n === 2 && total === 2 && xpBefore - xpAfter === earned && earned > 0 }
  })
  await T.row('Cancel keeps the session', 'trash icon → Cancel', 'still 2 rows', async () => {
    await page.getByRole('button', { name: 'Delete session' }).first().click()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await page.waitForTimeout(800)
    return { actual: `${await page.getByRole('button', { name: 'Delete session' }).count()} rows`, pass: (await page.getByRole('button', { name: 'Delete session' }).count()) === 2 }
  })
  T.save(); T.assertAll()
})

test('Privacy page', async ({ page }) => {
  const T = ftable('FT-privacy', 16, 'Privacy & Security page', 'To verify the privacy page states the camera rule and its "Export My Data" button downloads the user\'s data.')
  const acc = await makeAccount({ name: 'Pia Privacy' })
  await save(acc, record({ minutesAgo: 30 }))
  await uiLogin(page, acc)
  await T.row('Camera statement', '/settings/privacy', "'Your Camera Feed is Never Stored'", async () => {
    await page.goto('/settings/privacy')
    await page.getByText(/Your Camera Feed is Never Stored/).waitFor()
    return { actual: 'shown', pass: true }
  })
  await T.row('Export My Data', "click 'Export My Data'", 'a JSON file with the profile and sessions downloads', async () => {
    const resp = page.waitForResponse((r) => r.url().includes('/users/me/export'), { timeout: 10_000 }).catch(() => null)
    const dl = page.waitForEvent('download', { timeout: 8_000 }).catch(() => null)
    await page.getByRole('button', { name: /^Export$/ }).click()
    const [r, d] = await Promise.all([resp, dl])
    await page.waitForTimeout(1000)
    await shot(page, 'privacy-export')
    const msg = await text(page.locator('[role=alert], .text-mf-danger').first())
    return { actual: `GET /users/me/export → ${r ? r.status() : 'no request'}; download ${d ? d.suggestedFilename() : 'none'}${msg ? `; message "${msg}"` : ''}`, pass: !!d && r?.status() === 200 }
  })
  T.save(); T.assertAll()
})

test('Non-functional', async ({ page, browser }) => {
  const T = ftable('FT-nonfunctional', 17, 'Non-functional: responsive layout, reduced motion, load time, accessibility', 'To verify the main pages fit phone / tablet / desktop widths without horizontal scrolling, respect reduced motion, load within 2 s, and meet basic accessibility checks.')
  const acc = await makeAccount({ name: 'Nia Nonfunc' })
  for (let i = 0; i < 4; i++) await save(acc, record({ minutesAgo: 200 - i * 30, exercise: ['squat', 'pushup'][i % 2], valid: 8, acc: 88 }))
  await uiLogin(page, acc)
  for (const [w, h, label] of [[390, 844, 'phone 390 px'], [768, 1024, 'tablet 768 px'], [1440, 900, 'desktop 1440 px']]) {
    await T.row(`Responsive: ${label}`, '/dashboard, /workout/setup, /analytics, /gamification, /analytics/history', 'no horizontal scroll on any page', async () => {
      await page.setViewportSize({ width: w, height: h })
      const bad = []
      for (const p of ['/dashboard', '/workout/setup', '/analytics', '/gamification', '/analytics/history']) {
        await page.goto(p)
        await page.waitForTimeout(1500)
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
        if (over > 1) bad.push(`${p} +${over}px`)
        if (p === '/dashboard') await shot(page, `responsive-${w}`)
      }
      return { actual: bad.length ? bad.join(', ') : 'no overflow on 5 pages', pass: bad.length === 0 }
    })
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await T.row('Dashboard load time (PER-2: ≤ 2 s)', 'navigate to /dashboard (4 sessions, local API) until the KPIs show numbers', '≤ 2,000 ms', async () => {
    const t0 = Date.now()
    await page.goto('/dashboard')
    await page.waitForFunction(() => [...document.querySelectorAll('p')].some((p) => /^Level \d+$/i.test(p.textContent.trim())), null, { timeout: 15_000 })
    const ms = Date.now() - t0
    return { actual: `${ms} ms`, pass: ms <= 2000 }
  })
  await T.row('Reduced motion', 'prefers-reduced-motion: reduce, open /dashboard and /gamification', 'no running CSS / web animations longer than 0.2 s', async () => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce', baseURL: page.url().split('/dashboard')[0], timezoneId: 'Asia/Karachi' })
    const p = await ctx.newPage()
    await uiLogin(p, acc)
    const out = []
    for (const u of ['/dashboard', '/gamification']) {
      await p.goto(u)
      await p.waitForTimeout(1500)
      out.push(await p.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && (a.effect?.getTiming?.().duration ?? 0) > 200).length))
    }
    await ctx.close()
    return { actual: `long running animations: dashboard ${out[0]}, gamification ${out[1]}`, pass: out.every((n) => n === 0) }
  })
  await T.row('Accessibility basics', '/login, /register, /dashboard, /workout/setup', 'html lang set; every image has alt; every button / link has an accessible name; every input has a label', async () => {
    const issues = []
    await page.evaluate(() => localStorage.clear())
    for (const u of ['/login', '/register', '/dashboard', '/workout/setup']) {
      if (u === '/dashboard') await uiLogin(page, acc)
      await page.goto(u)
      await page.waitForTimeout(1500)
      const r = await page.evaluate(() => {
        const name = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || el.querySelector('img')?.alt || '').trim()
        const lab = (el) => el.getAttribute('aria-label') || el.labels?.length || el.getAttribute('aria-labelledby') || el.closest('label')
        return {
          lang: document.documentElement.lang,
          img: [...document.images].filter((i) => !i.hasAttribute('alt')).length,
          btn: [...document.querySelectorAll('button, a[href]')].filter((b) => !name(b)).map((b) => b.outerHTML.slice(0, 60)),
          input: [...document.querySelectorAll('input:not([type=hidden]):not([type=file]), select, textarea')].filter((i) => !lab(i)).map((i) => i.outerHTML.slice(0, 70)),
        }
      })
      if (!r.lang) issues.push(`${u}: no lang`)
      if (r.img) issues.push(`${u}: ${r.img} img without alt`)
      if (r.btn.length) issues.push(`${u}: ${r.btn.length} unnamed button/link`)
      if (r.input.length) issues.push(`${u}: ${r.input.length} unlabelled input (${r.input[0]})`)
    }
    return { actual: issues.length ? issues.join('; ') : 'no issues found', pass: issues.length === 0 }
  })
  T.save(); T.assertAll()
})
