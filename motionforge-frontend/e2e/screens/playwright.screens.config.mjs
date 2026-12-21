// Report screenshots of the Injury Risk and AI Coach pages (1440 × 900), on the same throwaway
// backend as the E2E suite (embedded PostgreSQL, never Supabase):
//   npx playwright test --config e2e/screens/playwright.screens.config.mjs
import base from '../playwright.config.mjs'

export default {
  ...base,
  testDir: './',
  outputDir: '../../../docs/testing/results/raw/e2e/artifacts-screens',
  reporter: [['list']],
  webServer: base.webServer.map((w) => ({ ...w, cwd: '../..' })),
}
