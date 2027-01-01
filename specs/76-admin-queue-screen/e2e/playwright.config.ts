import { defineConfig, devices } from '@playwright/test';

// QA-only harness for #76 (copied from #41). Playwright stays out of the repo by owner decision
// (#24). One local server at a time serves the static web export in DIST. The accounts API is mocked by
// route interception with synthetic accounts; every other host is aborted. Traces, HARs and failure
// screenshots are OFF.
export const WEB_PORT = Number(process.env.WEB_PORT ?? 8176);
export const DIST = process.env.DIST ?? 'dist-default';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 120_000,
  use: { baseURL: `http://127.0.0.1:${WEB_PORT}`, locale: 'en-US', timezoneId: 'America/Los_Angeles', trace: 'off', screenshot: 'off', video: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: `node e2e/support/serve-web.mjs ${DIST} ${WEB_PORT}`,
      url: `http://127.0.0.1:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
