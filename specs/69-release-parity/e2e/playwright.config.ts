import { defineConfig, devices } from '@playwright/test';

// QA-only harness for #69 (copied from #60). Playwright stays out of the repo by
// owner decision (#24): run it from a copy outside the repository. One local server: the deploy-style
// static web export in DIST (default dist-default, built with synthetic EXPO_PUBLIC_* values only).
// The accounts and session APIs are mocked by route interception with synthetic account "a"; every
// other host is aborted. The microphone is a synthetic tone (support/flow.ts). Traces, HARs and
// failure screenshots are OFF.
export const WEB_PORT = Number(process.env.WEB_PORT ?? 8160);
export const DIST = process.env.DIST ?? 'dist-default';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 120_000,
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    // The synthetic microphone's tone context starts without a click.
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
  },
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
