import { defineConfig, devices } from '@playwright/test';

// QA-only harness for #40 (copied from #42). Playwright stays out of the repo by owner decision (#24).
// No web server: each test runs the real checks with execFile and shows their output. The Firestore
// emulator must be running (firebase emulators:exec, README). Traces and screenshots are OFF.
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  timeout: 180_000,
  use: { trace: 'off', screenshot: 'off', video: 'off' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
