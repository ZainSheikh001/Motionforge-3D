// Part B (5.2) E2E — Playwright, Chromium (the installed Chrome channel). One command:
//   npm run test:e2e
// starts a throwaway backend (embedded PostgreSQL + migrations + demo seed, port 8010 —
// motionforge-backend/tests/qa/e2e_server.py; never Supabase) and Vite on 5175 pointed at it.
// Rows + Actual results → docs/testing/results/raw/e2e/*.json, screenshots →
// docs/testing/results/screenshots/e2e/.
import { defineConfig } from '@playwright/test'

const API_PORT = process.env.E2E_API_PORT ?? '8010'
const WEB_PORT = process.env.E2E_WEB_PORT ?? '5175'
const PY = process.platform === 'win32' ? '../motionforge-backend/venv/Scripts/python.exe' : '../motionforge-backend/venv/bin/python'

export default defineConfig({
  testDir: './specs',
  outputDir: '../../docs/testing/results/raw/e2e/artifacts',
  timeout: 180_000,
  expect: { timeout: 15_000 },
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list'], ['json', { outputFile: '../../docs/testing/results/raw/e2e/playwright-report.json' }]],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    channel: 'chrome',
    headless: true,
    timezoneId: 'Asia/Karachi',
    locale: 'en-US',
    viewport: { width: 1440, height: 900 },
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    screenshot: 'only-on-failure',
    trace: 'off',
    launchOptions: {
      // a fake webcam (test pattern, no person) granted without a prompt
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
    },
  },
  webServer: [
    {
      command: `"${PY}" ../motionforge-backend/tests/qa/e2e_server.py`,
      url: `http://127.0.0.1:${API_PORT}/health`,
      timeout: 240_000,
      reuseExistingServer: false,
      cwd: '..',
      env: { E2E_API_PORT: API_PORT },
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      command: `node scripts/copy-mediapipe.mjs && npx vite --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}`,
      timeout: 120_000,
      reuseExistingServer: false,
      cwd: '..',
      env: { VITE_API_URL: `http://localhost:${API_PORT}/api/v1` },
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
})
