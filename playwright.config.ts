import { defineConfig, devices } from '@playwright/test'

/**
 * End-to-end tests run against the built client (`pnpm build` first).
 *
 * - `web`: every scenario, in Chromium, against a host started per test. The main suite.
 * - `electron`: the `@smoke` scenarios against the desktop app, covering what only Electron does,
 *   and everything in `e2e/tests/desktop` (the desktop app's own windows), which the browsers leave out.
 * - `webkit`, `firefox`: every scenario in the other engines; run before a release and in CI.
 */
const DESKTOP_ONLY = /tests\/desktop\//

export default defineConfig({
  testDir: 'e2e/tests',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { trace: 'retain-on-failure' },
  projects: [
    { name: 'web', testIgnore: DESKTOP_ONLY, use: { ...devices['Desktop Chrome'] } },
    { name: 'electron', grep: /@smoke/, workers: 1 },
    { name: 'webkit', testIgnore: DESKTOP_ONLY, use: { ...devices['Desktop Safari'] } },
    { name: 'firefox', testIgnore: DESKTOP_ONLY, use: { ...devices['Desktop Firefox'] } },
  ],
})
