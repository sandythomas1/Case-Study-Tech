import { expect, type Locator, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MockApi, ok, openSignIn, signIn } from './api';

// #38 QA helpers. Synthetic account "a" (approved) against the mocked accounts service; the library
// read gets the synthetic library body. The report itself comes from the app's own fixture preview.
// This file is specs/38-report-screen/e2e/e2e/support/report.ts; captures go to specs/38-report-screen/screenshots.
// SHOTS_DIR lets a copy of this harness run outside the repository and still write captures here.
export const SHOTS = process.env.SHOTS_DIR ?? join(__dirname, '..', '..', '..', 'screenshots');
mkdirSync(SHOTS, { recursive: true });

const library = JSON.parse(readFileSync(join(__dirname, 'library.json'), 'utf8')) as unknown;

export const sizes = {
  desktop: { width: 1280, height: 800 },
  mobile: { width: 390, height: 844 },
} as const;
export type Size = keyof typeof sizes;

export const h1 = (page: Page) => page.getByRole('heading', { level: 1 });

export async function signInApproved(page: Page) {
  const api = new MockApi();
  api.setAccess('a', 'approved');
  api.protectedRoute.a = () => ok(library);
  await api.install(page);
  await openSignIn(page);
  await signIn(page, 'a');
  await expect(page.getByRole('heading', { level: 1, name: 'What would you like to practice?' })).toBeVisible();
  return api;
}

// In-app navigation (a reload would sign the synthetic student out): the history API plus a popstate,
// which the router follows as it would a link.
export async function goInApp(page: Page, path: string) {
  await page.evaluate((url) => {
    window.history.pushState({}, '', url);
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }));
  }, path);
}

export async function openPreview(page: Page, name: string) {
  await signInApproved(page);
  await goInApp(page, `/library/report?preview=${name}`);
  await expect(page).toHaveURL(new RegExp(`/library/report\\?preview=${name}$`));
}

// Everything a sighted student can read on the report screen right now.
export async function visibleText(page: Page) {
  return page.evaluate(() => document.body.innerText);
}

// Every accessible name a screen reader could read from an aria-label on a visible element.
export async function ariaLabels(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('[aria-label]')]
      .filter((el) => (el as HTMLElement).offsetParent !== null || el.tagName === 'svg')
      .map((el) => el.getAttribute('aria-label') ?? ''),
  );
}

// No score-like number: "3.6 / 5", "/5", "out of 5", "level 4", or a ring.
export async function expectNoNumbers(page: Page) {
  const text = await visibleText(page);
  expect(text, 'no "n / 5" score or level').not.toMatch(/\d(\.\d+)?\s*\/\s*5\b/);
  expect(text, 'no "/5" suffix').not.toMatch(/\/\s*5\b/);
  expect(text, 'no "out of"').not.toMatch(/out of \d/i);
  expect(text, 'no numeric average').not.toMatch(/Numeric average/);
  expect(text, 'no rated-scale caption').not.toMatch(/rated 1[–-]5/);
  for (const label of ['Beginning', 'Emerging', 'Developing', 'Consistent', 'Advanced']) {
    expect(text.split('\n').map((l) => l.trim()), `no level label ${label}`).not.toContain(label);
  }
  for (const label of await ariaLabels(page)) expect(label).not.toMatch(/out of \d|level \d/i);
  await expect(page.getByTestId('score-ring')).toHaveCount(0);
  await expect(page.getByTestId('report-secondary-average')).toHaveCount(0);
}

// SCO-9: never a percent on a score (the "20% weight" lines are weights, not scores) and never two decimals.
export async function expectNoPercentScore(page: Page) {
  const text = await visibleText(page);
  const percents = text.match(/\d+(\.\d+)?\s*%(?!\s*weight)/g) ?? [];
  expect(percents, 'no percent except category weights').toEqual([]);
  expect(text, 'no two-decimal score').not.toMatch(/(^|[^\d.])\d\.\d\d(?![\d.])/m);
}

// True when `first` comes before `second` in document order (what a screen reader and Tab follow).
export async function precedes(first: Locator, second: Locator) {
  const a = await first.elementHandle();
  const b = await second.elementHandle();
  return a!.evaluate((x, y) => Boolean(x.compareDocumentPosition(y as Node) & Node.DOCUMENT_POSITION_FOLLOWING), b);
}

// The ring's number and caption sit centred in the ring (RISK-05: the Figma "75 %" was off-centre).
export async function ringAlignment(page: Page, display: string) {
  return page.evaluate((shown) => {
    const svg = document.querySelector('[data-testid="score-ring"]') as SVGElement | null;
    if (!svg) return null;
    const ring = svg.getBoundingClientRect();
    const inside = (r: DOMRect) => r.left >= ring.left && r.right <= ring.right && r.top >= ring.top && r.bottom <= ring.bottom;
    const leaves = [...document.querySelectorAll('div')].filter((el) => el.children.length === 0);
    const number = leaves.find((el) => el.textContent?.trim() === shown && inside(el.getBoundingClientRect()));
    const caption = leaves.find((el) => /^of \d$/.test(el.textContent?.trim() ?? '') && inside(el.getBoundingClientRect()));
    if (!number) return { found: false };
    const n = number.getBoundingClientRect();
    const c = caption?.getBoundingClientRect();
    const blockTop = n.top;
    const blockBottom = c ? c.bottom : n.bottom;
    // The glyphs, not the line box: a Range measures the rendered text.
    const range = document.createRange();
    range.selectNodeContents(number);
    const glyphs = range.getBoundingClientRect();
    return {
      found: true,
      ring: { x: ring.left, y: ring.top, w: ring.width, h: ring.height },
      numberDx: Math.round((n.left + n.width / 2 - (ring.left + ring.width / 2)) * 10) / 10,
      glyphDx: Math.round((glyphs.left + glyphs.width / 2 - (ring.left + ring.width / 2)) * 10) / 10,
      captionDx: c ? Math.round((c.left + c.width / 2 - (ring.left + ring.width / 2)) * 10) / 10 : null,
      blockDy: Math.round(((blockTop + blockBottom) / 2 - (ring.top + ring.height / 2)) * 10) / 10,
      caption: caption?.textContent ?? null,
      ringText: svg.parentElement?.parentElement?.textContent ?? '',
    };
  }, display);
}

// Grows the viewport to the report's full height so one capture shows the whole screen (the app
// scrolls inside a ScrollView, so Playwright's fullPage alone would stop at the fold).
export async function shot(page: Page, name: string, size: Size) {
  await page.mouse.move(0, 0);
  const extra = await page.evaluate(() => {
    let most = 0;
    for (const el of document.querySelectorAll('div')) {
      const style = getComputedStyle(el);
      if (!/(auto|scroll)/.test(style.overflowY) || (el as HTMLElement).offsetParent === null) continue;
      most = Math.max(most, el.scrollHeight - el.clientHeight);
    }
    return most;
  });
  const base = sizes[size];
  if (extra > 0) await page.setViewportSize({ width: base.width, height: base.height + extra });
  await page.screenshot({ path: join(SHOTS, `${name}-${size}.png`), animations: 'disabled', caret: 'hide' });
  if (extra > 0) await page.setViewportSize(base);
}

// All axe violations (WCAG 2.0-2.2 A/AA and best practice).
export async function axeViolations(page: Page) {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  return page.evaluate(async () => {
    type Axe = { run(context: unknown, options: unknown): Promise<{ violations: { id: string; impact: string; nodes: { target: string[] }[] }[] }> };
    const axe = (window as unknown as { axe: Axe }).axe;
    const result = await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
    });
    return result.violations.map(({ id, impact, nodes }) => `${id} (${impact}): ${nodes.map((node) => node.target.join(' ')).join(', ')}`);
  });
}
