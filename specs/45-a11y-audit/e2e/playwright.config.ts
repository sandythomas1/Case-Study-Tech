import { defineConfig, devices } from '@playwright/test';

// QA-only harness for #45 (copied from #68, #33 and #224). Playwright stays out of the repo by owner
// decision (#24). One local server: the static web export named by DIST (default dist-default, a
// deploy-style export built with synthetic EXPO_PUBLIC_* values; see README.md). The accounts and
// session APIs are mocked by route interception with synthetic accounts; every other host is aborted.
// Traces, HARs and failure screenshots are OFF.
export const WEB_PORT = 8145;
export const DIST = process.env.DIST ?? 'dist-default';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 240_000,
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
