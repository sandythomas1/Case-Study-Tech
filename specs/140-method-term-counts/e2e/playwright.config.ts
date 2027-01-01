import { defineConfig, devices } from '@playwright/test';

// QA-only harness for #140 (copied from #213). Playwright stays out of the repo by owner decision
// (#24). Non-UI change: the demo shows the persona harness's real report in a transcript page, so
// there is no web server. The harness runs on a synthetic persona through its test seams: no model,
// no network, no cloud call.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 120_000,
  use: { trace: 'off', screenshot: 'off', video: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
