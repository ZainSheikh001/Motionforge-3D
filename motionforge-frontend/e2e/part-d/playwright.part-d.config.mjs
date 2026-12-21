// QA Part D-A / D-C — dataset clips through the REAL Live Workout page (webcam path) with
// Chrome's fake webcam playing each clip. Same throwaway stack as the E2E suite (local
// PostgreSQL backend on 8010 + Vite on 5175; never Supabase).
//   npx playwright test --config e2e/part-d/playwright.part-d.config.mjs
//   PARTD_FILTER=squat PARTD_LIMIT=5 …   (subset)      PARTD_MODE=latency …  (D-C repeats)
import { defineConfig } from '@playwright/test'
import base from '../playwright.config.mjs'

export default defineConfig({
  ...base,
  testDir: '.',
  testMatch: /d[ac]_.*\.spec\.mjs/,
  outputDir: '../../../docs/testing/results/part-d/tmp/pw-artifacts',
  timeout: 300_000,
  reporter: [['list'], ['json', { outputFile: '../../../docs/testing/results/part-d/tmp/pw-report.json' }]],
  use: { ...base.use, screenshot: 'off' },
  // same servers, paths relative to THIS config (motionforge-frontend = ../..)
  webServer: base.webServer.map((s) => ({ ...s, cwd: '../..' })),
})
