import { defineConfig, devices } from '@playwright/test';

// QA-only harness for #265 (copied from #264). Playwright stays out of the repo by owner decision
// (#24). Non-UI change: the demo shows real session-service output in a transcript page, so there is
// no web server. Persona replies come from a fake model (httpx.MockTransport): no model, no
// network, no cloud call.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 120_000,
  use: { trace: 'off', screenshot: 'off', video: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
