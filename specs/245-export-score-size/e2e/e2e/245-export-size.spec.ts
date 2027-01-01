import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { beat, caption } from './support/pr-demo';
import { h1, openPreview, SHOTS } from './support/report';

// #245 in real Chromium, on the preview export (synthetic fixtures, mocked services): press Export,
// take the page the app hands to its print frame, and measure its type. Also the PR demo: captions
// are no-ops unless PR_DEMO=1.

async function exportedPage(page: Page, name: string): Promise<string> {
  await page.addInitScript(() => {
    const store = window as unknown as { handed: string[] };
    store.handed = [];
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node instanceof HTMLIFrameElement && node.srcdoc) store.handed.push(node.srcdoc);
    }).observe(document, { childList: true, subtree: true });
  });
  await openPreview(page, name);
  await expect(h1(page)).toHaveText('Your feedback report');
  await page.getByTestId('report-actions').getByRole('button', { name: 'Export report to device' }).click();
  const handed = () => page.evaluate(() => (window as unknown as { handed: string[] }).handed);
  await expect.poll(async () => (await handed()).length).toBe(1);
  return (await handed())[0];
}

// Every line of text on the page that prints larger than the title.
const largerThanTitle = (page: Page) =>
  page.evaluate(() => {
    const size = (element: Element) => parseFloat(getComputedStyle(element).fontSize);
    const title = size(document.querySelector('h1')!);
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const lines: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      if (node.textContent?.trim() && size(node.parentElement!) > title) lines.push(node.textContent.trim());
    return lines;
  });

// The sentence shown in place of a score, with its size and weight beside the page's body text.
const sentence = (page: Page) =>
  page.locator('section.score p').evaluate((element) => {
    const { fontSize, fontWeight } = getComputedStyle(element);
    const body = getComputedStyle(document.body);
    return { text: element.textContent, fontSize, fontWeight, body: { fontSize: body.fontSize, fontWeight: body.fontWeight } };
  });

const noScore = [
  ['narrative-only', 'Written feedback only.'],
  ['insufficient-evidence', 'No overall score for this practice.'],
  ['safety-not-demonstrated-no-average', "Some categories couldn't be rated"],
] as const;

for (const [name, opening] of noScore) {
  const tag = name === 'narrative-only' ? [] : '@not-in-demo';
  test(`AC1 · ${name}: the sentence in place of a score is body text`, { tag }, async ({ page }) => {
    await caption(page, 'AC1 · A report with no overall score: press Export', 0);
    const html = await exportedPage(page, name);
    await beat(page, 1200);
    await page.setContent(html);
    await caption(page, 'AC1 · In the exported page, the sentence is now ordinary text', 0);
    await page.evaluate(() => window.scrollTo(0, 0));
    const { text, fontSize, fontWeight, body } = await sentence(page);
    expect(text).toContain(opening);
    expect.soft({ fontSize, fontWeight }).toEqual(body);
    expect.soft(await largerThanTitle(page)).toEqual([]);
    await page.screenshot({ path: join(SHOTS, `${name}.png`) });
    await beat(page, 2800);
  });
}

test('AC2 · scored-standard: only the score number is large', async ({ page }) => {
  await caption(page, 'AC2 · A report with an overall score: press Export', 0);
  const html = await exportedPage(page, 'scored-standard');
  await beat(page, 1200);
  await page.setContent(html);
  await caption(page, 'AC2 · The score number keeps its size', 0);
  expect.soft(await largerThanTitle(page)).toEqual(['3.6']);
  expect(await page.locator('p.score').evaluate((element) => getComputedStyle(element).fontSize)).toBe('40px'); // 30pt
  await page.screenshot({ path: join(SHOTS, 'scored-standard.png') });
  await beat(page, 2800);
});
