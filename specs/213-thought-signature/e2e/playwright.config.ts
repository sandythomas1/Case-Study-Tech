import { defineConfig, devices } from '@playwright/test';

// QA-only harness for #213 (copied from #211). Playwright stays out of the repo by owner decision
// (#24). Non-UI change: the demo shows real command output in a transcript page, so there is no web
// server. The G9 test calls the real model with the operator's login on synthetic fixtures.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 300_000,
  use: { trace: 'off', screenshot: 'off', video: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
