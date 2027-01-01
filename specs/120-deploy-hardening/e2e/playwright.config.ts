import { defineConfig, devices } from '@playwright/test';

// QA-only harness for #120 (pattern from #140). Playwright stays out of the repo by owner decision
// (#24). Non-UI change: the demo shows real command output in a transcript page, so there is no web
// server. Nothing calls the cloud: terraform validate is offline (init -backend=false), and the
// invariant tests and mutation check read files only.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 240_000,
  use: { trace: 'off', screenshot: 'off', video: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
