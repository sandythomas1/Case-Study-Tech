import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FlowApi, REPORT_TITLE, SHOTS, confirmEnd, graded, liveReport, openPreparation, sendAndWait, signInTo, startText, REPLIES } from './support/flow';

// #69 · Web PDF export parity (web column), on the deploy-style web export with every service mocked
// and a synthetic report (the scored-standard contract fixture as the live grader would send it).
// The app prints the report from a hidden, script-less iframe (src/report/exportReport.web.ts). This
// test keeps the page the app hands that frame (srcdoc), replaces the frame's print() with a counter
// so no dialog opens, then prints that same page to PDF with Chromium (the engine behind the web
// dialog's "Save as PDF") at Letter and A4. Evidence goes to specs/69-release-parity/evidence.

type Probe = { html: string[]; printed: number };

async function recordPrintFrame(page: Page) {
  await page.addInitScript(() => {
    const probe = { html: [] as string[], printed: 0 };
    (window as unknown as { __probe: typeof probe }).__probe = probe;
    const property = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc')!;
    Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', {
      ...property,
      set(this: HTMLIFrameElement, value: string) {
        probe.html.push(value);
        property.set!.call(this, value);
      },
    });
    // The app reaches the frame's window through contentWindow and calls print() on it; give it a
    // counter instead of the real dialog. The frame is same-origin, so the property can be set.
    const windowOf = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow')!;
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
      ...windowOf,
      get(this: HTMLIFrameElement) {
        const frame = windowOf.get!.call(this) as (Window & { print(): void }) | null;
        if (frame && this.title === 'Report export') {
          try {
            Object.defineProperty(frame, 'print', { configurable: true, value: () => void (probe.printed += 1) });
          } catch (error) {
            probe.html.push(`stub failed: ${String(error)}`);
          }
        }
        return frame;
      },
    });
  });
}

const probe = (page: Page) => page.evaluate(() => (window as unknown as { __probe: Probe }).__probe);

// What the browser keeps for this origin after the export: storage keys, IndexedDB names, caches.
const stored = (page: Page) =>
  page.evaluate(async () => ({
    local: Object.keys(localStorage),
    session: Object.keys(sessionStorage),
    idb: (await indexedDB.databases?.())?.map((d) => d.name) ?? [],
    caches: 'caches' in window ? await caches.keys() : [],
  }));

// The fonts Chromium actually drew each text run with (CDP), and how many glyphs each one drew.
async function renderedFonts(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('CSS.enable');
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: 'body *' });
  const fonts = new Map<string, number>();
  for (const nodeId of nodeIds) {
    const { fonts: used } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
    for (const f of used) fonts.set(f.familyName, (fonts.get(f.familyName) ?? 0) + f.glyphCount);
  }
  return Object.fromEntries(fonts);
}

const pageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g) ?? []).length;

test('web PDF export: print flow, fonts, page breaks, content and nothing stored (Letter and A4)', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await recordPrintFrame(page);
  const flow = await signInTo(page, new FlowApi());
  flow.end = graded(liveReport('scored-standard'));
  await openPreparation(page);
  await startText(page);
  await sendAndWait(page, 'What brings you in today?', REPLIES[0]);
  await confirmEnd(page);
  await expect(page.getByRole('heading', { level: 1, name: REPORT_TITLE })).toBeVisible();
  const screenText = await page.getByTestId('report-body').innerText();

  // P1 · Export opens the browser's print flow: one page handed to the frame, its print() called once.
  const downloads: string[] = [];
  page.on('download', (d) => downloads.push(d.suggestedFilename()));
  const before = flow.api.calls.length;
  await page.getByTestId('report-actions').getByRole('button', { name: 'Export report to device' }).click();
  await expect.poll(async () => (await probe(page)).printed).toBe(1);
  const { html } = await probe(page);
  expect(html).toHaveLength(1);
  const frame = page.locator('iframe[title="Report export"]');
  expect(await frame.getAttribute('sandbox')).toBe('allow-modals allow-same-origin');

  // P5 · Nothing left the browser or was written by the app: no request, no download, no storage.
  expect(flow.api.calls.length).toBe(before);
  expect(downloads).toEqual([]);
  const kept = await stored(page);
  const keptText = JSON.stringify(kept);
  writeFileSync(join(SHOTS, 'web-storage-after-export.json'), JSON.stringify(kept, null, 2));
  expect(keptText).not.toMatch(/report|feedback|strength|turn/i);

  // Print the handed page at Letter and A4, as the dialog's "Save as PDF" would.
  const results: Record<string, unknown> = {};
  for (const format of ['Letter', 'A4'] as const) {
    const pdfPage = await page.context().newPage();
    await pdfPage.setContent(html[0], { waitUntil: 'load' });
    await pdfPage.emulateMedia({ media: 'print' });
    const pdf = await pdfPage.pdf({ format, printBackground: true, preferCSSPageSize: false });
    const name = `web-report-${format.toLowerCase()}`;
    writeFileSync(join(SHOTS, `${name}.pdf`), pdf);
    // A print-media screenshot at the page's content width (Letter 8.5 in, A4 210 mm, less 16 mm margins).
    const width = Math.round((format === 'Letter' ? 8.5 * 96 : (210 / 25.4) * 96) - 2 * (16 / 25.4) * 96);
    await pdfPage.setViewportSize({ width, height: 1000 });
    await pdfPage.screenshot({ path: join(SHOTS, `${name}-print-media.png`), fullPage: true });

    // P2 · Fonts: the family each run was drawn with. P3 · CSS keeps sections whole.
    const fonts = await renderedFonts(pdfPage);
    const css = await pdfPage.evaluate(() => [...document.querySelectorAll('section')].map((s) => getComputedStyle(s).breakInside));
    // P4 · Content: the six categories, the boundary line, and no line the screen doesn't show.
    const text = await pdfPage.evaluate(() => document.body.innerText);
    results[format] = { bytes: pdf.length, header: pdf.subarray(0, 5).toString(), pages: pageCount(pdf), fonts, sectionBreakInside: [...new Set(css)] };
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pageCount(pdf)).toBeGreaterThanOrEqual(1);
    expect(css.every((v) => v === 'avoid')).toBe(true);
    for (const letter of ['A', 'B', 'C', 'D', 'E', 'F']) expect(text).toMatch(new RegExp(`(^|\\n)${letter}(\\s|\\n)`));
    expect(text).toContain('For education and practice only.');
    expect(text).not.toMatch(/\b(20\d\d-\d\d-\d\d|\d{1,2}\/\d{1,2}\/\d{2,4})\b/); // no dates (REP-5)
    const norm = (t: string) => t.toLowerCase().replace(/\s+/g, ' ');
    for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
      expect(norm(screenText), `PDF line on screen: ${line}`).toContain(norm(line));
    }
    await pdfPage.close();
    // PNG of each PDF page when pdftoppm is installed (optional; skipped quietly otherwise).
    try {
      execFileSync('pdftoppm', ['-png', '-r', '60', join(SHOTS, `${name}.pdf`), join(SHOTS, name)], { stdio: 'ignore' });
    } catch {
      results[`${format}-png`] = 'pdftoppm not available';
    }
  }
  writeFileSync(join(SHOTS, 'web-pdf-results.json'), JSON.stringify({ printed: (await probe(page)).printed, requestsDuringExport: 0, downloads, results }, null, 2));
});
