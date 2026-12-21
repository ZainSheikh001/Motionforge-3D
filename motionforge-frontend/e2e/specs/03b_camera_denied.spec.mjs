// Functional Testing — Live Workout with the camera permission DENIED (own browser: no fake-UI
// auto-accept; permission prompts are denied).
import { test } from '@playwright/test'
import { ftable, makeAccount, uiLogin, shot, text } from '../qa.mjs'

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--deny-permission-prompts'] }, permissions: [] })

test('Camera denied', async ({ page }) => {
  const T = ftable('FT-camera-denied', 10, 'Live Workout with camera access denied', 'To verify a clear error and a Retry button are shown when camera access is denied, and no session is started.')
  const acc = await makeAccount({ name: 'Den Denied' })
  await uiLogin(page, acc)
  await T.row('Camera permission denied', 'Start Workout with camera access blocked', "'Pose tracking failed to start' + 'Allow camera access…' + Retry; no LIVE badge", async () => {
    await page.goto('/workout/live')
    await page.getByRole('button', { name: /^Start Workout$/ }).click()
    await page.getByText(/Pose tracking failed to start/).waitFor({ timeout: 90_000 })
    const hint = (await page.getByText(/Allow camera access/).count()) > 0
    const retry = await page.getByRole('button', { name: 'Retry' }).isVisible()
    const live = await page.getByText(/^LIVE$/).count()
    const detail = await text(page.locator('p.text-mf-danger'))
    await shot(page, 'live-camera-denied')
    return { actual: `error shown, hint ${hint}, Retry ${retry}, LIVE ${live}; detail "${detail}"`, pass: hint && retry && live === 0 }
  })
  T.save(); T.assertAll()
})
