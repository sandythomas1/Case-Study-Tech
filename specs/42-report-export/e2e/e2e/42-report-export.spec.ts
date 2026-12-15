import { expect, test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beat, caption } from './support/pr-demo';
import { h1, openPreview, SHOTS } from './support/report';

// #42 on the preview web export (synthetic fixtures, synthetic account "a", mocked APIs, every other
// host aborted). Doubles as the PR demo: captions are no-ops unless PR_DEMO=1.
//
// The browser's print dialog can't be driven from a test, so the page records each report page the
// app hands to its print frame (the frame's srcdoc), without changing what the app does. The test then
// prints that page to a real PDF with Chromium, the engine behind the web dialog's "Save as PDF".

const REPORT = 'Your feedback report';
const PDF_DIR = process.env.PDF_DIR ?? SHOTS;

type Handed = { html: string; sandbox: string | null };

async function recordExports(page: Page) {
  await page.addInitScript(() => {
    const property = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc')!;
    Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', {
      ...property,
      set(this: HTMLIFrameElement, value: string) {
        const store = window as unknown as { __exports?: { html: string; sandbox: string | null }[] };
        store.__exports = [...(store.__exports ?? []), { html: value, sandbox: this.getAttribute('sandbox') }];
        property.set!.call(this, value);
      },
    });
  });
}

const handed = (page: Page) => page.evaluate(() => (window as unknown as { __exports?: Handed[] }).__exports ?? []);

async function exportFrom(page: Page, name: string) {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  const button = page.getByTestId('report-actions').getByRole('button', { name: 'Export report to device' });
  await button.scrollIntoViewIfNeeded();
  const before = requests.length;
  await button.click();
  await expect.poll(async () => (await handed(page)).length).toBe(1);
  const [{ html, sandbox }] = await handed(page);
  return { html, sandbox, requestsDuringExport: requests.slice(before) };
}

// Every line of text the student can read in the report body, top to bottom.
const screenLines = (page: Page) =>
  page.getByTestId('report-body').evaluate((body) => {
    const actions = body.querySelector('[data-testid="report-actions"]');
    const ring = body.querySelector('[data-testid="score-ring"]')?.parentElement;
    const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
    const lines: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (actions?.contains(node) || ring?.contains(node)) continue;
      const text = node.textContent?.trim();
      if (text) lines.push(text);
    }
    return lines;
  });

async function printed(page: Page, html: string, name: string) {
  const pdfPage = await page.context().newPage();
  await pdfPage.setContent(html, { waitUntil: 'load' });
  const pdf = await pdfPage.pdf({ format: 'Letter', printBackground: true });
  writeFileSync(join(PDF_DIR, `${name}.pdf`), pdf);
  await pdfPage.emulateMedia({ media: 'print' });
  // The words as written (textContent): CSS shows the eyebrows in capitals, which innerText would copy.
  const text = await pdfPage.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const parts: string[] = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) parts.push(node.textContent ?? '');
    return parts.join('\n');
  });
  await pdfPage.screenshot({ path: join(SHOTS, `${name}-export-page.png`), fullPage: true });
  await pdfPage.close();
  return { bytes: pdf.length, header: pdf.subarray(0, 5).toString(), text };
}

for (const name of ['scored-standard', 'narrative-only', 'safety-not-demonstrated', 'narrative-only-crisis-not-determined']) {
  test(`AC1 + AC2 · ${name}: the exported PDF matches the screen, built in the browser with no request`, async ({ page }) => {
    await recordExports(page);
    await openPreview(page, name);
    await expect(h1(page)).toHaveText(REPORT);
    const lines = await screenLines(page);
    const { html, sandbox, requestsDuringExport } = await exportFrom(page, name);

    // AC2: nothing left the browser while the PDF was made.
    expect(requestsDuringExport).toEqual([]);
    expect(sandbox).toBe('allow-modals allow-same-origin');
    expect(html).toContain(`default-src 'none'`);

    // AC1: every line on screen is in the PDF, in the same order.
    const pdf = await printed(page, html, `42-${name}`);
    expect(pdf.header).toBe('%PDF-');
    expect(pdf.bytes).toBeGreaterThan(10_000);
    let from = 0;
    for (const line of lines) {
      const at = pdf.text.indexOf(line, from);
      expect(at, `PDF has "${line}" after position ${from}`).toBeGreaterThanOrEqual(0);
      from = at + line.length;
    }
    // The screen's controls aren't in the PDF.
    expect(pdf.text).not.toContain('Export report to device');
    expect(pdf.text).not.toContain('Leave report');
  });
}

test('PR demo · export the report, then leave through the dialog that offers export first', async ({ page }) => {
  await recordExports(page);
  await caption(page, '#42 · Export makes the PDF on this device: no server, no storage', 0);
  await openPreview(page, 'narrative-only');
  await expect(h1(page)).toHaveText(REPORT);
  await beat(page, 900);
  const { html, requestsDuringExport } = await exportFrom(page, 'narrative-only');
  expect(requestsDuringExport).toEqual([]);
  await caption(page, 'AC2 · Export pressed: 0 network requests; the browser opens its print dialog ("Save as PDF")', 0);
  await beat(page, 1500);

  await caption(page, 'AC3 · Leaving asks first, and Export comes before either way out', 0);
  await page.getByTestId('report-actions').getByRole('button', { name: 'Leave report' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText("Your written feedback and examples won't be available again.");
  const buttons = await dialog.getByRole('button').allTextContents();
  expect(buttons.findIndex((text) => text.includes('Export report'))).toBe(0);
  await page.screenshot({ path: join(SHOTS, '42-leave-dialog-desktop.png') });
  await beat(page, 1500);
  await dialog.getByRole('button', { name: 'Export report' }).click();
  await expect.poll(async () => (await handed(page)).length).toBe(2);
  await caption(page, 'AC3 · Export from the dialog works too; the student stays in the dialog', 0);
  await expect(dialog).toBeVisible();
  await beat(page, 1200);

  await caption(page, 'AC1 · The saved PDF: the same report, same words, same order', 0);
  await page.setContent(html, { waitUntil: 'load' });
  await page.emulateMedia({ media: 'print' });
  await beat(page, 1800);
  await page.mouse.wheel(0, 700);
  await beat(page, 1500);
});
