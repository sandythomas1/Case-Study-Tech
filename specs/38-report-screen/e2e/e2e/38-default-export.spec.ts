import { expect, test } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { h1, openPreview, shot, sizes } from './support/report';

// Run with DIST=dist-default: the deploy-style export (no EXPO_PUBLIC_REPORT_PREVIEW).
const ROOT = join(__dirname, '..');
const FIXTURE_TEXT = [
  'weighing on you',
  'Ask one more open question about sleep',
  'synthetic-fixture',
  'safety-not-demonstrated-no-average',
  'refused-version',
  'scored-highest',
];

function bundle(dir: string) {
  const js = join(ROOT, dir, '_expo/static/js/web');
  return readdirSync(js).map((file) => readFileSync(join(js, file), 'utf8')).join('\n');
}

test.skip(process.env.DIST !== 'dist-default', 'needs DIST=dist-default');

test('AC6 · the default export bundles no fixture; the preview export does (control)', () => {
  const plain = bundle('dist-default');
  const preview = bundle('dist-preview');
  const hits = FIXTURE_TEXT.map((text) => `${text}: default=${plain.split(text).length - 1} preview=${preview.split(text).length - 1}`);
  console.log(`BUNDLE ${JSON.stringify(hits)}`);
  for (const text of FIXTURE_TEXT) {
    expect(plain.includes(text), `default export contains "${text}"`).toBe(false);
    expect(preview.includes(text), `preview export contains "${text}"`).toBe(true);
  }
  expect(plain.includes('EXPO_PUBLIC_REPORT_PREVIEW')).toBe(false);
});

for (const size of ['desktop', 'mobile'] as const) {
  test(`AC6 · /library/report in a default build shows "No feedback report is open." (${size})`, async ({ page }) => {
    await page.setViewportSize(sizes[size]);
    await openPreview(page, 'scored-standard');
    await expect(h1(page)).toHaveText('No feedback report is open.');
    await expect(page.getByText('Reflects the client')).toHaveCount(0);
    await expect(page.getByTestId('score-hero')).toHaveCount(0);
    await shot(page, 'default-build-no-report', size);
  });
}
