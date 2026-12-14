import { defineConfig, devices } from '@playwright/test';

// QA-only harness for #224 (copied from #41) (copied from #42, #38, #183 and #43). Playwright stays out of the repo by owner decision
// (#24). One local server at a time: the static web export named by DIST (default dist-preview, the
// export built with EXPO_PUBLIC_REPORT_PREVIEW=1; dist-default is the deploy-style export). The
// accounts and session APIs are mocked by route interception with synthetic account "a"; every other
// host is aborted. Traces, HARs and failure screenshots are OFF.
export const WEB_PORT = 8141;
export const DIST = process.env.DIST ?? 'dist-default';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 120_000,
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
