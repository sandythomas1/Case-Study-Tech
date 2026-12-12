import { defineConfig, devices } from '@playwright/test';

// QA-only harness for #211 (copied from #38). Playwright stays out of the repo by owner decision (#24).
// It serves the deploy-style static web export of apps/student (DIST, default apps/student/dist/web).
// The sign-in card needs no account, so no API is mocked: every request to another host is aborted.
// Traces, HARs and failure screenshots are OFF.
export const WEB_PORT = 8211;
export const DIST = process.env.DIST ?? '../../../apps/student/dist/web';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 60_000,
  use: { baseURL: `http://127.0.0.1:${WEB_PORT}`, trace: 'off', screenshot: 'off', video: 'off' },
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
