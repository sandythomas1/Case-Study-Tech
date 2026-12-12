import { defineConfig } from '@playwright/test';

const recording = process.env.PR_DEMO === '1';
const size = { width: 1280, height: 720 };

export default defineConfig({
  testDir: '.',
  testMatch: 'grounding.spec.ts',
  workers: 1,
  outputDir: '../demo/test-results',
  reporter: recording
    ? [['list'], ['json', { outputFile: '../demo/report.json' }]]
    : 'list',
  use: {
    viewport: size,
    video: recording ? { mode: 'on', size } : 'off',
  },
});
