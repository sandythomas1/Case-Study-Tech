import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { beat, caption } from './support/pr-demo';
import { h1, openPreview, SHOTS } from './support/report';

// #247 in real Chromium, on the preview export (synthetic fixture, mocked services). Also the PR demo.
const LINE = 'Based on 12 messages in your conversation';

test('AC1 · the report and its export count messages', async ({ page }) => {
  await page.addInitScript(() => {
    const store = window as unknown as { handed: string[] };
    store.handed = [];
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node instanceof HTMLIFrameElement && node.srcdoc) store.handed.push(node.srcdoc);
    }).observe(document, { childList: true, subtree: true });
  });
  await caption(page, 'AC1 · The report counts messages, so it no longer clashes with the turn labels', 0);
  await openPreview(page, 'narrative-only');
  await expect(h1(page)).toHaveText('Your feedback report');
  await beat(page, 1200);
  const line = page.getByText(/^Based on /);
  await line.scrollIntoViewIfNeeded();
  await expect(line).toHaveText(LINE);
  await page.screenshot({ path: join(SHOTS, 'report.png') });
  await beat(page, 2200);

  await page.getByTestId('report-actions').getByRole('button', { name: 'Export report to device' }).click();
  const handed = () => page.evaluate(() => (window as unknown as { handed: string[] }).handed);
  await expect.poll(async () => (await handed()).length).toBe(1);
  await page.setContent((await handed())[0]);
  await caption(page, 'AC1 · The exported page says the same', 0);
  await expect(page.getByText(/^Based on /)).toHaveText(LINE);
  await page.screenshot({ path: join(SHOTS, 'export.png'), fullPage: true });
  await beat(page, 2600);
});
