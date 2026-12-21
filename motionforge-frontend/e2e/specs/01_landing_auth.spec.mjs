// Functional Testing — Landing, Registration + onboarding, Login / logout / password, Profile + mode.
import { test, expect } from '@playwright/test'
import { createHmac } from 'node:crypto'
import { ftable, api, makeAccount, uiLogin, uniqueEmail, shot, text } from '../qa.mjs'

const SECRET = 'e2e-secret-key-0123456789abcdef0123'   // e2e_server.py SECRET_KEY (throwaway)
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
function jwt(payload) {
  const h = b64({ alg: 'HS256', typ: 'JWT' })
  const p = b64(payload)
  return `${h}.${p}.${createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url')}`
}
const path = (page) => new URL(page.url()).pathname


test('Landing page', async ({ page }) => {
  const T = ftable('FT-landing', 1, 'Landing page', 'To verify the public landing page loads for visitors, its calls to action lead to registration and login, and logged-in users go straight to the Dashboard.')
  await T.row('Loads when logged out', 'GET /, no token', 'landing page with headline and sign-up button', async () => {
    await page.goto('/')
    const h1 = await text(page.locator('h1'))
    await shot(page, 'landing')
    return { actual: `${path(page)}, h1 "${h1.slice(0, 60)}"`, pass: path(page) === '/' && h1.length > 0 }
  })
  await T.row('Primary call to action', 'click the first link to /register', '/register', async () => {
    await page.goto('/')
    await page.locator('a[href="/register"]').first().click()
    await page.waitForURL('**/register')
    return { actual: path(page), pass: path(page) === '/register' }
  })
  await T.row('Login link', 'click a link to /login', '/login', async () => {
    await page.goto('/')
    await page.locator('a[href="/login"]').first().click()
    await page.waitForURL('**/login')
    return { actual: path(page), pass: path(page) === '/login' }
  })
  await T.row('Logged-in visitor', 'valid session, open /', 'redirected to /dashboard', async () => {
    const acc = await makeAccount()
    await uiLogin(page, acc)
    await page.goto('/')
    await page.waitForURL('**/dashboard')
    return { actual: path(page), pass: path(page) === '/dashboard' }
  })
  T.save(); T.assertAll()
})

test('Registration and onboarding', async ({ page }) => {
  const T = ftable('FT-register', 2, 'Registration and onboarding', 'To verify the registration form validates every field, refuses an existing email, and a new account is taken through onboarding (profile → mode → preferences → plan) to the Dashboard.')
  const fill = async ({ name = 'Reg Tester', email = uniqueEmail('reg'), pw = 'Secret#2026', pw2 = pw, terms = true } = {}) => {
    await page.goto('/register')
    await page.evaluate(() => localStorage.clear())
    await page.goto('/register')
    if (name) await page.locator('input[placeholder="Alex Johnson"]').fill(name)
    if (email) await page.locator('input[type=email]').fill(email)
    const p = page.locator('input[type=password]')
    if (pw) await p.nth(0).fill(pw)
    if (pw2) await p.nth(1).fill(pw2)
    if (terms) await page.locator('input[type=checkbox]').check()
    await page.getByRole('button', { name: /^Create Account/ }).click()
    await page.waitForTimeout(800)
  }
  const msg = async (re) => (await page.getByText(re).count()) > 0
  await T.row('Empty form', 'submit with nothing filled', 'errors: full name, email, password required; terms', async () => {
    await fill({ name: '', email: '', pw: '', pw2: '', terms: false })
    const got = { name: await msg(/Full name is required/), email: await msg(/Email is required/), pw: await msg(/Password is required/), terms: await msg(/You must accept the terms/) }
    return { actual: got, pass: Object.values(got).every(Boolean) && path(page) === '/register' }
  })
  await T.row('Invalid email', "email 'abc@'", 'not submitted: stays on /register with an email validation message (app or browser)', async () => {
    await fill({ email: 'abc@' })
    const app = await msg(/Enter a valid email/)
    const native = await page.locator('input[type=email]').evaluate((el) => el.validationMessage)
    return { actual: `${path(page)}; app message ${app ? 'shown' : 'none'}; browser message "${native}"`, pass: path(page) === '/register' && (app || native.length > 0) }
  })
  await T.row('Weak password', "'abc12' (5 characters)", "'Password must be at least 6 characters'", async () => {
    await fill({ pw: 'abc12' })
    return { actual: (await msg(/at least 6 characters/)) ? 'message shown' : 'not shown', pass: await msg(/at least 6 characters/) }
  })
  await T.row('Passwords differ', "'Secret#2026' / 'Secret#2027'", "'Passwords do not match'", async () => {
    await fill({ pw2: 'Secret#2027' })
    return { actual: (await msg(/Passwords do not match/)) ? 'message shown' : 'not shown', pass: await msg(/Passwords do not match/) }
  })
  await T.row('Terms not accepted', 'checkbox unticked', "'You must accept the terms'", async () => {
    await fill({ terms: false })
    return { actual: (await msg(/You must accept the terms/)) ? 'message shown' : 'not shown', pass: await msg(/You must accept the terms/) }
  })
  const existing = await makeAccount({ onboarded: false })
  await T.row('Existing email', existing.email, "stays on /register with 'Email already registered'", async () => {
    await fill({ email: existing.email })
    await page.waitForTimeout(800)
    const shown = await msg(/already registered/i)
    return { actual: `${path(page)}, message ${shown ? 'shown' : 'not shown'}`, pass: path(page) === '/register' && shown }
  })
  const email = uniqueEmail('new')
  await T.row('Valid registration', `name, ${email}, 'Secret#2026', terms`, 'account created → /onboarding/profile', async () => {
    await fill({ email })
    await page.waitForURL('**/onboarding/profile', { timeout: 20_000 })
    return { actual: path(page), pass: path(page) === '/onboarding/profile' }
  })
  await T.row('Onboarding to the Dashboard', 'age 24, 178 cm, 72 kg, Intermediate → Gym → Build Strength, 4 days → plan', 'every step saves; ends on /dashboard; profile stored', async () => {
    const steps = []
    await page.locator('input[placeholder="25"]').fill('24')
    await page.locator('input[placeholder="175"]').fill('178')
    await page.locator('input[placeholder="70"]').fill('72')
    await page.getByRole('button', { name: /^Intermediate$/ }).click()
    await page.getByRole('button', { name: /Continue/ }).click()
    await page.waitForURL('**/onboarding/mode'); steps.push(path(page))
    await page.getByRole('button', { name: /Gym Training/ }).click()
    await page.getByRole('button', { name: /Continue to Preferences/ }).click()
    await page.waitForURL('**/onboarding/preferences'); steps.push(path(page))
    await page.getByRole('button', { name: /Build Strength/ }).click()
    await page.getByRole('button', { name: /^4\b/ }).first().click()
    const finish = page.getByRole('button', { name: /Generate|Create|Complete|Finish|Continue/i }).last()
    await finish.click()
    await page.waitForURL('**/onboarding/workout-plan', { timeout: 20_000 }); steps.push(path(page))
    await shot(page, 'onboarding-plan')
    await page.getByRole('button', { name: /Dashboard/i }).last().click()
    await page.waitForURL('**/dashboard', { timeout: 20_000 }); steps.push(path(page))
    const token = await page.evaluate(() => localStorage.getItem('motionforge_token'))
    const prof = (await api('/profile/me', { token })).body
    const got = `${steps.join(' → ')}; profile ${prof.age} y, ${prof.height_cm} cm, ${prof.weight_kg} kg, ${prof.fitness_level}, ${prof.preferred_mode}, ${prof.workout_goal}, ${prof.days_per_week} d`
    return { actual: got, pass: path(page) === '/dashboard' && prof.age === 24 && prof.preferred_mode === 'gym' && prof.days_per_week === 4 }
  })
  T.save(); T.assertAll()
})

test('Login, logout and password', async ({ page }) => {
  const T = ftable('FT-login', 3, 'Login, logout, protected routes and password reset', 'To verify login with valid and invalid credentials, logout, redirection of protected pages, an expired session, and the forgot / reset password flow.')
  const acc = await makeAccount()
  const loginWith = async (email, pw) => {
    await page.goto('/login')
    await page.evaluate(() => localStorage.clear())
    await page.goto('/login')
    if (email) await page.locator('input[type=email]').fill(email)
    if (pw) await page.locator('input[type=password]').first().fill(pw)
    await page.getByRole('button', { name: /Sign In|Log In|Login/i }).first().click()
    await page.waitForTimeout(1500)
  }
  await T.row('Valid login', acc.email, '/dashboard', async () => {
    await loginWith(acc.email, acc.password)
    await page.waitForURL('**/dashboard', { timeout: 15_000 })
    return { actual: path(page), pass: path(page) === '/dashboard' }
  })
  await T.row('Wrong password', 'registered email, wrong password', "stays on /login, 'Invalid email or password.'", async () => {
    await loginWith(acc.email, 'Wrong#2026')
    const shown = (await page.getByText(/Invalid email or password/).count()) > 0
    return { actual: `${path(page)}, message ${shown ? 'shown' : 'not shown'}`, pass: path(page) === '/login' && shown }
  })
  await T.row('Unknown user', 'unregistered email', 'same message as a wrong password', async () => {
    await loginWith(uniqueEmail('nobody'), 'Secret#2026')
    const shown = (await page.getByText(/Invalid email or password/).count()) > 0
    return { actual: `${path(page)}, message ${shown ? 'shown' : 'not shown'}`, pass: path(page) === '/login' && shown }
  })
  await T.row('Empty fields', 'nothing typed', "'Email is required', 'Password is required'", async () => {
    await loginWith('', '')
    const a = (await page.getByText(/Email is required/).count()) > 0
    const b = (await page.getByText(/Password is required/).count()) > 0
    return { actual: { email: a, password: b }, pass: a && b }
  })
  await T.row('Logout', 'Log out in the sidebar', '/login, token removed', async () => {
    await uiLogin(page, acc)
    await page.getByRole('button', { name: /Log out/ }).first().click()
    await page.waitForURL('**/login')
    const tok = await page.evaluate(() => localStorage.getItem('motionforge_token'))
    return { actual: `${path(page)}, token ${tok ? 'still there' : 'removed'}`, pass: path(page) === '/login' && !tok }
  })
  await T.row('Protected page when logged out', 'open /analytics without a token', 'redirected to /login', async () => {
    await page.goto('/analytics')
    await page.waitForURL('**/login')
    return { actual: path(page), pass: path(page) === '/login' }
  })
  await T.row('Expired session', 'expired JWT in localStorage, open /dashboard', 'API 401 → back to /login', async () => {
    const expired = jwt({ sub: acc.user.id, exp: Math.floor(Date.now() / 1000) - 60 })
    await page.goto('/login')
    await page.evaluate(([t, u]) => { localStorage.setItem('motionforge_token', t); localStorage.setItem('motionforge_user', JSON.stringify({ ...u, onboarding_step: 'completed' })); localStorage.setItem('mf_onboarding_step', 'completed') }, [expired, acc.user])
    await page.goto('/dashboard')
    await page.waitForURL('**/login', { timeout: 20_000 })
    return { actual: path(page), pass: path(page) === '/login' }
  })
  await T.row('Forgot password', `email ${acc.email}`, "'Check your inbox'", async () => {
    await page.goto('/forgot-password')
    await page.locator('input[type=email]').fill(acc.email)
    await page.getByRole('button', { name: /Send|Reset/i }).first().click()
    await page.getByText(/Check your inbox/).waitFor()
    return { actual: "'Check your inbox' shown", pass: true }
  })
  await T.row('Reset password with a valid link', '/reset-password?token=<reset token>, new password', "'Password updated!' and the new password logs in", async () => {
    const tok = jwt({ sub: acc.email, type: 'reset', exp: Math.floor(Date.now() / 1000) + 600 })
    await page.goto(`/reset-password?token=${tok}`)
    const p = page.locator('input[type=password]')
    await p.nth(0).fill('Brand#New1'); await p.nth(1).fill('Brand#New1')
    await page.getByRole('button', { name: /Reset|Update|Save/i }).first().click()
    await page.getByText(/Password updated!/).waitFor()
    const r = await api('/auth/login', { method: 'POST', body: { email: acc.email, password: 'Brand#New1' } })
    return { actual: `'Password updated!' shown; login with new password ${r.status}`, pass: r.status === 200 }
  })
  await T.row('Reset password with an expired link', 'token expired 1 min ago', 'an "expired" message; password unchanged', async () => {
    const tok = jwt({ sub: acc.email, type: 'reset', exp: Math.floor(Date.now() / 1000) - 60 })
    await page.goto(`/reset-password?token=${tok}`)
    const p = page.locator('input[type=password]')
    await p.nth(0).fill('Other#New1'); await p.nth(1).fill('Other#New1')
    await page.getByRole('button', { name: /Reset|Update|Save/i }).first().click()
    await page.waitForTimeout(1200)
    const el = page.getByText(/expired/i).first()
    const shown = (await page.getByText(/expired/i).count()) > 0
    const r = await api('/auth/login', { method: 'POST', body: { email: acc.email, password: 'Other#New1' } })
    return { actual: `${shown ? `"${await text(el)}"` : 'no message'}; login with the rejected password ${r.status}`, pass: shown && r.status === 401 }
  })
  T.save(); T.assertAll()
})

test('Profile and training mode', async ({ page }) => {
  const T = ftable('FT-profile', 4, 'Edit profile and training mode', 'To verify profile edits persist after a reload and that switching Gym ↔ Athlete changes the mode badge and the exercise list (5 vs 4).')
  const acc = await makeAccount({ name: 'Pat Profile' })
  await uiLogin(page, acc)
  await T.row('Edit profile, reload persists', 'Settings → Edit Profile: weight 72.5, Save, reload', 'weight 72.5 after reload (and in the API)', async () => {
    await page.goto('/settings/profile')
    const w = page.locator('input[placeholder="70"]')
    await w.fill('72.5')
    await page.getByRole('button', { name: /Save Changes/ }).click()
    await page.waitForTimeout(1500)
    await page.reload()
    await page.waitForTimeout(1500)
    const v = await page.locator('input[placeholder="70"]').inputValue()
    const apiW = (await api('/profile/me', { token: acc.token })).body.weight_kg
    return { actual: `field ${v}, API ${apiW}`, pass: Number(v) === 72.5 && Number(apiW) === 72.5 }
  })
  const listCount = async () => {
    await page.goto('/workout/setup')
    await page.waitForTimeout(1500)
    const names = { Squat: /Squat/, 'Bicep Curl': /Bicep Curl/, 'Push-up': /Push-up/, 'Side Bend': /Side Bend/, 'Bent-over Row': /Bent-over.*Row/ }
    const shown = []
    for (const [n, re] of Object.entries(names)) if ((await page.getByText(re).count()) > 0) shown.push(n)
    return shown
  }
  await T.row('Gym mode', 'profile mode gym → Workout Setup', 'badge Gym, 5 exercises incl. Bicep Curl', async () => {
    const badge = await page.locator('[data-testid=mode-badge]').first().getAttribute('data-mode')
    const shown = await listCount()
    await shot(page, 'setup-gym')
    return { actual: `badge ${badge}, ${shown.length}: ${shown.join(', ')}`, pass: badge === 'gym' && shown.length === 5 }
  })
  await T.row('Switch to Athlete', 'Settings → edit preferences → mode Athletic Performance → preferences → plan → Dashboard', 'badge Athlete, 4 exercises, no Bicep Curl', async () => {
    await page.goto('/onboarding/mode')
    await page.getByRole('button', { name: /Athletic Performance/ }).click()
    await page.getByRole('button', { name: /Continue to Preferences/ }).click()
    await page.waitForURL('**/onboarding/preferences')
    await page.getByRole('button', { name: /Generate|Create|Complete|Finish|Continue/i }).last().click()
    await page.waitForURL('**/onboarding/workout-plan', { timeout: 20_000 })
    await page.getByRole('button', { name: /Dashboard/i }).last().click()
    await page.waitForURL('**/dashboard', { timeout: 20_000 })
    const shown = await listCount()
    const badge = await page.locator('[data-testid=mode-badge]').first().getAttribute('data-mode')
    await shot(page, 'setup-athlete')
    return { actual: `badge ${badge}, ${shown.length}: ${shown.join(', ')}`, pass: badge === 'athlete' && shown.length === 4 && !shown.includes('Bicep Curl') }
  })
  T.save(); T.assertAll()
})
