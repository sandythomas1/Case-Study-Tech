import type { Page } from '@playwright/test';

// axe-core injected into the page (no app dependency), WCAG 2.0-2.2 A/AA tags as #45 asks. The
// best-practice tag runs too, so the review can list those apart from AA failures.
export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

export type AxeNode = { target: string; html: string; summary: string };
export type AxeFinding = { id: string; impact: string | null; help: string; tags: string[]; aa: boolean; nodes: AxeNode[] };
export type AxeRun = { violations: AxeFinding[]; incomplete: AxeFinding[]; passes: number; version: string };

export async function runAxe(page: Page): Promise<AxeRun> {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  return page.evaluate(async (tags) => {
    type Raw = { id: string; impact: string | null; help: string; tags: string[]; nodes: { target: string[]; html: string; failureSummary?: string }[] };
    const axe = (window as unknown as {
      axe: { version: string; run(c: unknown, o: unknown): Promise<{ violations: Raw[]; incomplete: Raw[]; passes: Raw[] }> };
    }).axe;
    const result = await axe.run(document, { runOnly: { type: 'tag', values: [...tags, 'best-practice'] }, resultTypes: ['violations', 'incomplete'] });
    const map = (r: Raw) => ({
      id: r.id,
      impact: r.impact,
      help: r.help,
      tags: r.tags,
      aa: r.tags.some((t) => tags.includes(t)),
      nodes: r.nodes.map((n) => ({ target: n.target.join(' '), html: n.html.slice(0, 160), summary: (n.failureSummary ?? '').replace(/\s+/g, ' ').slice(0, 240) })),
    });
    return { violations: result.violations.map(map), incomplete: result.incomplete.map(map), passes: result.passes.length, version: axe.version };
  }, WCAG_TAGS);
}

// WCAG 2.5.8 Target Size (Minimum), checked directly as well: every visible control is at least
// 24 by 24 CSS px (inline links in a sentence are exempt).
export async function smallTargets(page: Page) {
  return page.evaluate(() => {
    const controls = [...document.querySelectorAll<HTMLElement>('button, a[href], [role="button"], [role="link"], [role="tab"], input, textarea, select, [role="checkbox"]')];
    return controls
      .filter((el) => !el.closest('[inert]') && el.offsetParent !== null)
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && (r.width < 24 || r.height < 24))
      .map(({ el, r }) => `${el.getAttribute('role') ?? el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.innerText || '').trim().slice(0, 40)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
  });
}

// WCAG 1.4.10 Reflow: at 320 CSS px nothing needs horizontal scrolling (page or any scroll box).
export async function horizontalOverflow(page: Page) {
  return page.evaluate(() => {
    const out: string[] = [];
    const root = document.scrollingElement!;
    if (root.scrollWidth > root.clientWidth + 1) out.push(`page scrolls sideways: ${root.scrollWidth} > ${root.clientWidth}`);
    for (const el of document.querySelectorAll<HTMLElement>('div')) {
      if (el.closest('[inert]') || el.offsetParent === null) continue;
      const style = getComputedStyle(el);
      if (/(auto|scroll)/.test(style.overflowX) && el.scrollWidth > el.clientWidth + 1)
        out.push(`scroll box scrolls sideways: ${el.scrollWidth} > ${el.clientWidth} (${(el.innerText || '').trim().slice(0, 40)})`);
    }
    // Content cut off at the right edge of the viewport.
    for (const el of document.querySelectorAll<HTMLElement>('h1, h2, p, button, [role="button"], textarea, [role="heading"]')) {
      if (el.closest('[inert]') || el.offsetParent === null) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.right > innerWidth + 1) out.push(`cut off at the right edge: "${(el.innerText || '').trim().slice(0, 40)}" right=${Math.round(r.right)}`);
    }
    return out;
  });
}

// WCAG 1.4.12 Text Spacing: the bookmarklet's spacing, then any text box whose content no longer fits
// (clipped by overflow hidden) is reported.
export async function applyTextSpacing(page: Page) {
  await page.addStyleTag({
    content: '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; } p, div[dir] { margin-bottom: 2em; }',
  });
  await page.waitForTimeout(300);
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('div, button, textarea')) {
      if (el.closest('[inert]') || el.offsetParent === null) continue;
      if (el.clientWidth <= 1 && el.clientHeight <= 1) continue; // words for screen readers only
      const style = getComputedStyle(el);
      const clipsY = style.overflowY === 'hidden' || style.overflow === 'hidden';
      const clipsX = style.overflowX === 'hidden' || style.overflow === 'hidden';
      const hasText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
      if (!hasText && el.tagName !== 'BUTTON') continue;
      if ((clipsY && el.scrollHeight > el.clientHeight + 2) || (clipsX && el.scrollWidth > el.clientWidth + 2))
        out.push(`text clipped: "${(el.innerText || '').trim().slice(0, 50)}" ${el.scrollWidth}x${el.scrollHeight} in ${el.clientWidth}x${el.clientHeight}`);
    }
    return out;
  });
}
