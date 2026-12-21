// Functional Testing — Dashboard, Workout Setup, Feature flags / hidden exercises.
import { test } from '@playwright/test'
import { ftable, api, makeAccount, uiLogin, record, save, shot, text } from '../qa.mjs'

const path = (page) => new URL(page.url()).pathname
const KHI_WEEKDAY = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Karachi' })).getDay()

test('Dashboard', async ({ page }) => {
  const T = ftable('FT-dashboard', 5, 'Dashboard', "To verify the Dashboard's empty state for a new user, that its KPIs equal the backend numbers after sessions, and its links (KPIs, recent sessions, Today's Workout) work.")
  const acc = await makeAccount({ name: 'Dana Dash', mode: 'gym', goal: 'strength', days: 4 })
  await uiLogin(page, acc)
  await T.row('New user: empty state', 'account with no sessions', "'Start your first workout', 'No sessions yet', 0 sessions", async () => {
    await page.goto('/dashboard')
    await page.getByText(/No sessions yet/).first().waitFor()
    const first = (await page.getByText(/Start your first workout/).count()) > 0
    const total = await text(page.locator('p', { hasText: 'Total Sessions' }).locator('xpath=preceding-sibling::p[1]'))
    await shot(page, 'dashboard-empty')
    return { actual: `first-workout card ${first}, Total Sessions "${total}"`, pass: first && total === '0' }
  })
  for (const [i, r] of [[0, { minutesAgo: 90, valid: 10, acc: 90, rejected: 2 }], [1, { minutesAgo: 60, exercise: 'pushup', valid: 8, acc: 80 }], [2, { minutesAgo: 30, exercise: 'dumbbell_bicep_curl', valid: 6, acc: 95 }]]) {
    void i
    await save(acc, record(r))
  }
  const ov = (await api('/analytics/overview?tz=Asia/Karachi', { token: acc.token })).body
  const gm = (await api('/gamification/me?tz=Asia/Karachi', { token: acc.token })).body
  await T.row('KPIs after 3 sessions = backend', '3 saved sessions; GET /analytics/overview + /gamification/me', `Total ${ov.total_sessions}, accuracy ${ov.avg_accuracy}%, streak ${ov.current_streak_days} day, Level ${gm.level}`, async () => {
    await page.goto('/dashboard')
    await page.getByText(/Recent Sessions/).first().waitFor()
    await page.waitForTimeout(1500)
    const kpi = async (label) => text(page.locator('p', { hasText: label }).locator('xpath=preceding-sibling::p[1]'))
    const got = { total: await kpi('Total Sessions'), acc: await kpi('Avg Accuracy'), streak: await kpi('Current Streak'), level: await kpi('Current Level') }
    await shot(page, 'dashboard-kpis')
    const want = { total: String(ov.total_sessions), acc: `${ov.avg_accuracy}%`, streak: `${ov.current_streak_days} ${ov.current_streak_days === 1 ? 'day' : 'days'}`, level: `Level ${gm.level}` }
    return { actual: got, pass: JSON.stringify(got).toLowerCase() === JSON.stringify(want).toLowerCase() }
  })
  await T.row('KPI cards are clickable', "click the 'Avg Accuracy' card", 'opens the matching detail page (e.g. Analytics)', async () => {
    await page.goto('/dashboard')
    await page.getByText(/Avg Accuracy/).first().click()
    await page.waitForTimeout(1200)
    return { actual: path(page), pass: path(page) !== '/dashboard' }
  })
  await T.row('Recent session opens its summary', 'click the newest Recent Sessions row', '/workout/summary?id=<that session>', async () => {
    await page.goto('/dashboard')
    const row = page.locator('button', { hasText: /reps ·/ }).first()
    const label = await text(row)
    await row.click()
    await page.waitForURL('**/workout/summary**')
    const list = (await api('/sessions?limit=1', { token: acc.token })).body.items[0]
    return { actual: `"${label.slice(0, 50)}" → ${page.url().split('5175')[1]}`, pass: page.url().includes(`id=${list.id}`) }
  })
  await T.row('View all → History', "'View all' link", '/analytics/history', async () => {
    await page.goto('/dashboard')
    await page.getByRole('link', { name: 'View all' }).click()
    await page.waitForURL('**/analytics/history')
    return { actual: path(page), pass: path(page) === '/analytics/history' }
  })
  const wd = KHI_WEEKDAY()
  const restToday = ![1, 2, 4, 5].includes(wd)
  await T.row("Today's Workout (real date)", `Gym, strength, 4 days/week; today is weekday ${wd} in Karachi`, restToday ? "'Rest Day'" : 'the planned exercises', async () => {
    await page.goto('/dashboard')
    await page.waitForTimeout(1500)
    const rest = (await page.getByText(/Rest Day/).count()) > 0
    return { actual: rest ? "'Rest Day' shown" : 'workout exercises shown', pass: rest === restToday }
  })
  await T.row("Today's Workout on a Monday (?debug=1&day=1)", 'Gym strength rotation, Monday = Upper body', 'Bicep Curl, Row and Push-up listed', async () => {
    await page.goto('/dashboard?debug=1&day=1')
    await page.waitForTimeout(1500)
    const names = []
    for (const [n, re] of [['Bicep Curl', /Bicep Curl/], ['Row', /Row/], ['Push-up', /Push-up/]]) if ((await page.getByText(re).count()) > 0) names.push(n)
    await shot(page, 'dashboard-monday')
    return { actual: names.join(', ') || 'none', pass: names.length === 3 }
  })
  await T.row('KPI card by keyboard (added at retest, D-8)', "Tab to the 'Total Sessions' card, press Enter", '/analytics/history', async () => {
    await page.goto('/dashboard')
    await page.getByText(/Total Sessions/).first().waitFor()
    const card = page.getByTestId('kpi-Total Sessions')
    await card.focus()
    const focused = await card.evaluate((el) => el === document.activeElement)
    await page.keyboard.press('Enter')
    await page.waitForURL('**/analytics/history')
    return { actual: `focusable ${focused}; Enter → ${path(page)}`, pass: focused && path(page) === '/analytics/history' }
  })
  T.save(); T.assertAll()
})

test('Workout Setup', async ({ page }) => {
  const T = ftable('FT-setup', 6, 'Workout Setup', "To verify the setup options: Today's plan, Custom sets (1–5) and reps (5–50) with invalid values refused, the Athlete-only 60 s challenge, the 'Today's sets are done' state and starting a session.")
  const gym = await makeAccount({ name: 'Sam Setup', mode: 'gym', goal: 'strength', days: 4 })
  await uiLogin(page, gym)
  const open = async (q = '') => { await page.goto(`/workout/setup?exercise=squat${q}`); await page.getByTestId('choice-custom').waitFor(); await page.waitForTimeout(1200) }
  const start = () => page.getByRole('button', { name: /Start Session/ })
  const setVal = async (label, v) => { const el = page.getByLabel(label, { exact: true }); await el.fill(String(v)); await page.waitForTimeout(400) }
  await T.row('Exercise not in today\'s plan → Custom 3 × 10', 'Gym; squat on a day it is not planned (?debug=1&day=1, Upper body)', "Custom selected, 'Next: Set 1 of 3 · 10 reps'", async () => {
    await open('&debug=1&day=1')
    const active = await page.getByTestId('choice-custom').getAttribute('data-active')
    const sp = await text(page.getByTestId('set-progress'))
    return { actual: `custom active ${active}; "${sp}"`, pass: active === 'true' && /Set 1 of 3/i.test(sp) && /10 reps/i.test(sp) }
  })
  for (const [name, label, v] of [['Sets 6 (max 5)', 'Sets', 6], ['Sets 0', 'Sets', 0], ['Reps 4 (min 5)', 'Reps per set', 4], ['Reps 51 (max 50)', 'Reps per set', 51]]) {
    await T.row(`Custom: ${name}`, `type ${v} in '${label}'`, 'error message shown, Start Session disabled', async () => {
      await open()
      await setVal(label, v)
      const err = await text(page.locator('[data-testid=choice-custom] p.text-mf-danger'))
      const disabled = await start().isDisabled()
      return { actual: `error "${err}", start disabled ${disabled}`, pass: err.length > 0 && disabled }
    })
  }
  await T.row('Custom: 1 × 5 (lowest valid)', 'Sets 1, Reps 5', 'no error, Start Session enabled, Set 1 of 1', async () => {
    await open()
    await setVal('Sets', 1); await setVal('Reps per set', 5)
    await page.waitForTimeout(1000)
    const err = await text(page.locator('[data-testid=choice-custom] p.text-mf-danger'))
    return { actual: `error "${err}", start enabled ${await start().isEnabled()}, "${await text(page.getByTestId('set-progress'))}"`, pass: !err && (await start().isEnabled()) }
  })
  await T.row('Stepper buttons stop at the limits', "Sets 5, then press 'More sets'", "'More sets' disabled at 5", async () => {
    await open()
    await setVal('Sets', 5)
    return { actual: `More sets disabled ${await page.getByRole('button', { name: 'More sets' }).isDisabled()}`, pass: await page.getByRole('button', { name: 'More sets' }).isDisabled() }
  })
  await T.row('Gym: no 60 s challenge', 'Gym account', "no 'Max reps in 60 s' option", async () => {
    await open()
    const n = await page.getByTestId('choice-challenge').count()
    return { actual: `${n} challenge option(s)`, pass: n === 0 }
  })
  await T.row("Today's plan option (planned exercise)", 'Gym strength 4 days, Monday (?debug=1&day=1), Bicep Curl', "'Today's plan' selected: 'Upper body: 3 × 8 · rest 90 s'", async () => {
    await page.goto('/workout/setup?exercise=dumbbell_bicep_curl&debug=1&day=1')
    await page.getByTestId('choice-plan').waitFor()
    await page.waitForTimeout(1000)
    const t = await text(page.getByTestId('choice-plan'))
    const active = await page.getByTestId('choice-plan').getAttribute('data-active')
    await shot(page, 'setup-plan')
    return { actual: `active ${active}; "${t}"`, pass: active === 'true' && /3 × 8/.test(t) && /rest 90 s/.test(t) }
  })
  const tgt = { sets: 3, reps: 10, rest_s: 90 }
  const gid = crypto.randomUUID()
  for (const n of [1, 2, 3]) await save(gym, record({ minutesAgo: 40 - n * 5, valid: 10, target: tgt, set_number: n, target_reached: true, source: 'custom', group_id: gid }))
  await T.row("Today's sets are done", '3 custom 3 × 10 squat sets saved today (API)', "'Today's sets are done'", async () => {
    await open()
    await page.getByText(/Today's sets are done/).first().waitFor()
    return { actual: `"${await text(page.getByTestId('set-progress'))}"`.slice(0, 120), pass: true }
  })
  await T.row('Start a session', 'Custom 2 × 5, Start Session', '/workout/live, set spec stored (Set 1 of 2)', async () => {
    await open()
    await setVal('Sets', 2); await setVal('Reps per set', 5)
    await page.waitForTimeout(1200)
    await start().click()
    await page.waitForURL('**/workout/live')
    const spec = JSON.parse(await page.evaluate(() => localStorage.getItem('mf_session_spec')) || 'null')
    return { actual: `${path(page)}; spec ${JSON.stringify(spec && { source: spec.source, target: spec.target, set: spec.set_number })}`, pass: path(page) === '/workout/live' && spec?.set_number === 1 && spec?.target?.sets === 2 }
  })
  const ath = await makeAccount({ name: 'Ari Athlete', mode: 'athlete', goal: 'stamina', days: 4 })
  await uiLogin(page, ath)
  await T.row('Athlete: 60 s challenge offered', 'Athlete account, push-up', "'Max reps in 60 s' option with 'No best yet for this exercise'", async () => {
    await page.goto('/workout/setup?exercise=pushup')
    await page.getByTestId('choice-challenge').waitFor()
    await page.waitForTimeout(1200)
    const t = await text(page.getByTestId('choice-challenge'))
    await shot(page, 'setup-athlete-challenge')
    return { actual: `"${t.slice(0, 130)}"`, pass: /Max reps in 60 s/.test(t) && /No best yet/.test(t) }
  })
  T.save(); T.assertAll()
})

test('Feature flags and hidden exercises', async ({ page }) => {
  const T = ftable('FT-flags', 7, 'Feature flags (Injury, Chatbot) and hidden exercises', 'To verify the out-of-scope modules are not reachable (navigation, Dashboard, direct URL) and Deadlift / Hip Thrust cannot be selected.')
  const acc = await makeAccount({ name: 'Flo Flags' })
  await uiLogin(page, acc)
  await T.row('Sidebar', 'all navigation links on /dashboard', 'no link to the old Injury pages or Chatbot; Injury Risk (/injury) and AI Coach (/coach) shown', async () => {
    await page.goto('/dashboard')
    await page.waitForTimeout(1000)
    const hrefs = await page.locator('a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href')))
    const bad = hrefs.filter((h) => /\/injury\/|chatbot/i.test(h))
    const shown = ['/injury', '/coach'].filter((h) => hrefs.includes(h))
    return { actual: `${bad.length ? `found ${bad.join(', ')}` : 'none to /injury/* or /chatbot'}; shown ${shown.join(', ') || 'none'}`, pass: bad.length === 0 && shown.length === 2 }
  })
  await T.row('Dashboard Quick Access', 'Quick Access cards', "'Analytics' and 'Leaderboard' only (no 'Injury Risk', 'AI Chatbot')", async () => {
    await page.goto('/dashboard')
    await page.getByText(/Quick Access/).first().waitFor()
    // the Quick Access section only (the sidebar now has an 'Injury Risk' link to the new /injury page)
    const qa = page.getByText(/Quick Access/).first().locator('xpath=..')
    const inj = await qa.getByText('Injury Risk', { exact: true }).count()
    const bot = await qa.getByText('AI Chatbot', { exact: true }).count()
    return { actual: `Injury Risk ${inj}, AI Chatbot ${bot}`, pass: inj === 0 && bot === 0 }
  })
  for (const url of ['/injury/analysis', '/injury/recommendations', '/injury/anything', '/chatbot']) {
    await T.row(`Direct URL ${url}`, `open ${url}`, 'redirected to /dashboard', async () => {
      await page.goto(url)
      await page.waitForURL('**/dashboard', { timeout: 10_000 })
      return { actual: path(page), pass: path(page) === '/dashboard' }
    })
  }
  for (const [url, heading] of [['/injury', 'Injury Risk'], ['/coach', 'AI Coach']]) {
    await T.row(`Direct URL ${url}`, `open ${url}`, `the ${heading} page opens (flag on)`, async () => {
      await page.goto(url)
      await page.getByRole('heading', { name: heading, exact: true }).waitFor({ timeout: 10_000 })
      return { actual: `${path(page)} · heading "${heading}"`, pass: path(page) === url }
    })
  }
  await T.row('Exercise picker', 'Workout Setup exercise list (Gym)', 'no Deadlift or Hip Thrust', async () => {
    await page.goto('/workout/setup')
    await page.waitForTimeout(1500)
    const d = await page.getByText(/Deadlift/).count()
    const h = await page.getByText(/Hip Thrust/).count()
    return { actual: `Deadlift ${d}, Hip Thrust ${h}`, pass: d === 0 && h === 0 }
  })
  await T.row('Hidden exercise by URL', '/workout/setup?exercise=deadlift', 'deadlift not selected / not startable', async () => {
    await page.goto('/workout/setup?exercise=deadlift')
    await page.waitForTimeout(1500)
    const sel = await text(page.getByText(/Selected Exercise/).locator('xpath=..'))
    return { actual: `"${sel.slice(0, 80)}"`, pass: !/Deadlift/.test(sel) }
  })
  await T.row('History exercise filter', 'History page filter options', 'no Deadlift or Hip Thrust', async () => {
    await page.goto('/analytics/history')
    await page.waitForTimeout(1500)
    const opts = await page.locator('select option, [role=option]').allInnerTexts().catch(() => [])
    const bodyHas = (await page.getByText(/Deadlift|Hip Thrust/).count()) > 0
    return { actual: `options [${opts.join(', ').slice(0, 120)}]; Deadlift / Hip Thrust on page ${bodyHas}`, pass: !bodyHas }
  })
  T.save(); T.assertAll()
})
