import { expect, test, type Page } from '@playwright/test';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyTextSpacing, horizontalOverflow, runAxe, smallTargets, type AxeFinding } from './support/axe';
import { axTree } from './support/axtree';
import { composer, REPLY, RESULTS, SHOTS, sizes, type Size } from './support/flow';
import { reach, sendTurn, settle, STATES, toSession, type StateName } from './support/states';

// #45 R5 (AC3): axe-core with wcag2a, wcag2aa, wcag21a, wcag21aa and wcag22aa (plus best practice,
// reported apart) on every screen and state of the core flow, at 1280x800 and 390x844, on the
// deploy-style web export with mocked services. Also WCAG 2.5.8 target size checked directly, the
// browser's accessibility tree for each state (R2), and 1.4.10 reflow / 200% zoom / 1.4.12 text
// spacing spot checks on the session and report screens. Results go to results/ and to the
// markdown summary named by AXE_MD (default results/axe-results.md).

type Row = { state: StateName | string; size: Size | string; violations: AxeFinding[]; small: string[]; error?: string };
const rows: Row[] = [];
const AXE_MD = process.env.AXE_MD ?? join(RESULTS, 'axe-results.md');
let axeVersion = '';
mkdirSync(join(RESULTS, 'aria'), { recursive: true });

async function scan(page: Page, state: StateName | string, size: Size | string) {
  await settle(page);
  const run = await runAxe(page);
  axeVersion = run.version;
  const small = await smallTargets(page);
  rows.push({ state, size, violations: run.violations, small });
  writeFileSync(join(RESULTS, `axe-${state}-${size}.json`), JSON.stringify({ state, size, ...run, small }, null, 2));
  return { run, small };
}

for (const size of ['desktop', 'mobile'] as const) {
  for (const state of STATES) {
    test(`R5 · axe WCAG 2.2 AA · ${state} · ${size}`, async ({ page }) => {
      await page.setViewportSize(sizes[size]);
      try {
        await reach(page, state);
      } catch (error) {
        writeFileSync(join(RESULTS, `axe-${state}-${size}.json`), JSON.stringify({ state, size, error: String(error).split('\n')[0], violations: [], small: [] }, null, 2));
        throw error;
      }
      const { run, small } = await scan(page, state, size);
      if (size === 'desktop') {
        const tree = await axTree(page);
        const snapshot = await page.locator('body').ariaSnapshot();
        writeFileSync(
          join(RESULTS, 'aria', `${state}.txt`),
          `# ${state} (desktop 1280x800)\n\n## Chromium accessibility tree (CDP; honours inert)\n${tree.tree}\n\n## Live regions\n${tree.liveRegions.join('\n') || '(none)'}\n\n## Unnamed controls\n${tree.unnamedControls.join('\n') || '(none)'}\n\n## Playwright ariaSnapshot (does not honour inert)\n${snapshot}\n`,
        );
        expect.soft(tree.unnamedControls, `${state}: every control has an accessible name (4.1.2)`).toEqual([]);
      }
      await page.screenshot({ path: join(SHOTS, 'states', `${state}-${size}.png`), animations: 'disabled', caret: 'hide' }).catch(async () => {
        mkdirSync(join(SHOTS, 'states'), { recursive: true });
        await page.screenshot({ path: join(SHOTS, 'states', `${state}-${size}.png`), animations: 'disabled', caret: 'hide' });
      });
      const aa = run.violations.filter((v) => v.aa).map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target).join(', ')}`);
      expect.soft(aa, `${state} ${size}: no WCAG 2.2 A/AA violations`).toEqual([]);
      expect.soft(small, `${state} ${size}: every target at least 24x24 (2.5.8)`).toEqual([]);
    });
  }
}

// 1.4.10 Reflow at 320 CSS px, 1.4.4 at 200% zoom (1280x800 at 200% is a 640x400 CSS viewport), and
// 1.4.12 Text Spacing, on the two screens with the most content: the session and the report.
const zoomStates: StateName[] = ['session-active', 'session-waiting', 'voice-active', 'voice-reply-as-text', 'voice-interrupted', 'report', 'preparation-routine', 'history-populated'];
const zooms = { 'reflow-320': { width: 320, height: 256 }, 'zoom-200': { width: 640, height: 400 } } as const;

for (const state of zoomStates) {
  for (const [label, viewport] of Object.entries(zooms)) {
    test(`R5 · ${label} · ${state}`, async ({ page }) => {
      await page.setViewportSize(sizes.desktop);
      await reach(page, state);
      await page.setViewportSize(viewport);
      await settle(page);
      const overflow = await horizontalOverflow(page);
      if (state === 'session-active') {
        // The conversation must still be readable: the log keeps some height, and the newest reply
        // can be seen (without it the student loses the conversation at 400% zoom).
        const log = page.getByRole('log', { name: 'Practice conversation' });
        const box = await log.boundingBox();
        const height = Math.round(box?.height ?? 0);
        writeFileSync(join(RESULTS, `${label}-session-log-height.txt`), `viewport ${viewport.width}x${viewport.height}: conversation log ${height} px tall\n`);
        expect.soft(height, `${label}: the conversation log is still visible (1.4.10)`).toBeGreaterThanOrEqual(48);
      }
      if (state.startsWith('voice-')) {
        // The voice stage holds the status, the warnings and a reply shown as text, so it must keep
        // some height and be reachable by scrolling the screen.
        const stage = page.getByTestId('voice-stage');
        const height = Math.round((await stage.boundingBox())?.height ?? 0);
        writeFileSync(join(RESULTS, `${label}-${state}-stage-height.txt`), `viewport ${viewport.width}x${viewport.height}: voice stage ${height} px tall\n`);
        expect.soft(height, `${label} ${state}: the voice stage is still visible (1.4.10)`).toBeGreaterThanOrEqual(48);
        await stage.scrollIntoViewIfNeeded();
        await expect.soft(stage, `${label} ${state}: the voice stage can be scrolled into view`).toBeInViewport();
      }
      writeFileSync(join(RESULTS, `${label}-${state}.txt`), overflow.join('\n') || '(no horizontal overflow)');
      mkdirSync(join(SHOTS, 'zoom'), { recursive: true });
      await page.screenshot({ path: join(SHOTS, 'zoom', `${label}-${state}.png`), animations: 'disabled', caret: 'hide' });
      const { run } = await scan(page, state, label);
      expect.soft(overflow, `${state} at ${label}: no two-dimensional scrolling (1.4.10)`).toEqual([]);
      expect.soft(run.violations.filter((v) => v.aa).map((v) => v.id), `${state} at ${label}: no AA violations`).toEqual([]);
    });
  }
  test(`R5 · text-spacing · ${state}`, async ({ page }) => {
    await page.setViewportSize(sizes.mobile);
    await reach(page, state);
    const clipped = await applyTextSpacing(page);
    writeFileSync(join(RESULTS, `text-spacing-${state}.txt`), clipped.join('\n') || '(no clipped text)');
    mkdirSync(join(SHOTS, 'zoom'), { recursive: true });
    await page.screenshot({ path: join(SHOTS, 'zoom', `text-spacing-${state}.png`), animations: 'disabled', caret: 'hide' });
    expect.soft(clipped, `${state}: no text clipped with 1.4.12 spacing`).toEqual([]);
  });
}

// A long text conversation (12 turns, 24 bubbles) keeps the layout: the conversation log scrolls
// inside itself, the page doesn't grow, the composer stays on screen and the newest reply is in view.
for (const size of ['desktop', 'mobile'] as const) {
  test(`R5 · long conversation (12 turns) · ${size}`, async ({ page }) => {
    await page.setViewportSize(sizes[size]);
    await toSession(page);
    const log = page.getByRole('log', { name: 'Practice conversation' });
    const before = await log.boundingBox();
    for (let turn = 1; turn <= 12; turn += 1) {
      await sendTurn(page, `Synthetic question number ${turn}: how has this week been for you?`);
      await expect(page.getByText(REPLY, { exact: true })).toHaveCount(turn);
    }
    await settle(page);
    const layout = await page.evaluate(() => {
      const logEl = document.querySelector('[role="log"]') as HTMLElement;
      const box = document.querySelector('textarea')!.getBoundingClientRect();
      const bubbles = [...logEl.querySelectorAll('div')].filter((el) => el.innerText?.trim() === 'Mostly school, I guess. Exams have been a lot.');
      const last = bubbles[bubbles.length - 1].getBoundingClientRect();
      const frame = logEl.getBoundingClientRect();
      const root = document.scrollingElement!;
      // Any scroll container other than the log that now scrolls (the page or the session body).
      const outer = [...document.querySelectorAll<HTMLElement>('div')].filter((el) => {
        if (el === logEl || logEl.contains(el) || el.closest('[inert]') || el.offsetParent === null) return false;
        const style = getComputedStyle(el);
        return /(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1 && el.contains(logEl);
      }).length;
      return {
        logScrolls: logEl.scrollHeight > logEl.clientHeight + 1,
        logScrollHeight: logEl.scrollHeight,
        logClientHeight: logEl.clientHeight,
        pageScrolls: root.scrollHeight > root.clientHeight + 1,
        outerScrollers: outer,
        composerInView: box.top >= 0 && box.bottom <= innerHeight,
        lastReplyInView: last.top >= frame.top - 1 && last.bottom <= frame.bottom + 1,
      };
    });
    const after = await log.boundingBox();
    writeFileSync(join(RESULTS, `long-conversation-${size}.txt`), `${JSON.stringify({ ...layout, logHeightBefore: before?.height, logHeightAfter: after?.height }, null, 2)}\n`);
    mkdirSync(join(SHOTS, 'zoom'), { recursive: true });
    await page.screenshot({ path: join(SHOTS, 'zoom', `long-conversation-${size}.png`), animations: 'disabled', caret: 'hide' });
    expect.soft(layout.logScrolls, 'the log scrolls internally').toBe(true);
    expect.soft(layout.pageScrolls, 'the page does not grow').toBe(false);
    expect.soft(layout.outerScrollers, 'no scroll container around the log scrolls').toBe(0);
    expect.soft(Math.round(after?.height ?? 0), 'the log keeps its height').toBe(Math.round(before?.height ?? -1));
    expect.soft(layout.composerInView, 'the composer stays on screen').toBe(true);
    expect.soft(layout.lastReplyInView, 'the newest reply is scrolled into view').toBe(true);
    await expect(composer(page)).toBeVisible();
  });
}

test.afterAll(() => {
  const order = (name: string) => {
    const i = STATES.indexOf(name as StateName);
    return i < 0 ? 999 : i;
  };
  const sizeOrder = ['desktop', 'mobile', 'reflow-320', 'zoom-200'];
  rows.length = 0;
  if (existsSync(RESULTS))
    for (const f of readdirSync(RESULTS).filter((name) => /^axe-.+\.json$/.test(name))) {
      const saved = JSON.parse(readFileSync(join(RESULTS, f), 'utf8')) as Row & { version?: string };
      if (saved.version) axeVersion = saved.version;
      const named = f.match(/^axe-(.+)-(desktop|mobile|reflow-320|zoom-200)\.json$/);
      rows.push({ state: saved.state ?? named?.[1] ?? f, size: saved.size ?? named?.[2] ?? '?', violations: saved.violations, small: saved.small ?? [], error: saved.error });
    }
  rows.sort((a, b) => sizeOrder.indexOf(String(a.size)) - sizeOrder.indexOf(String(b.size)) || order(String(a.state)) - order(String(b.state)));
  const aaRows = rows.flatMap((r) => r.violations.filter((v) => v.aa).map((v) => ({ r, v })));
  const bpRows = rows.flatMap((r) => r.violations.filter((v) => !v.aa).map((v) => ({ r, v })));
  const line = (r: Row, v: AxeFinding) =>
    v.nodes.map((n) => `| ${r.state} | ${r.size} | \`${v.id}\` | ${v.impact ?? '-'} | ${v.tags.filter((t) => /^wcag\d/.test(t)).join(' ') || 'best-practice'} | \`${n.target.replace(/\|/g, '\\|')}\` | ${n.summary.replace(/\|/g, '/').slice(0, 140)} |`).join('\n');
  const md = [
    '# #45 axe-core results (raw)',
    '',
    `axe-core ${axeVersion}, tags wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa (+ best-practice, listed apart). Deploy-style web export,`,
    'mocked services, synthetic data. Generated by `specs/45-a11y-audit/e2e/e2e/45-wcag-axe.spec.ts`.',
    '',
    '## Per state and viewport',
    '',
    '| State | Viewport | AA violations (rule ids) | Best-practice (rule ids) | Targets < 24 px (2.5.8) |',
    '|---|---|---|---|---|',
    ...rows.map((r) =>
      r.error
        ? `| ${r.state} | ${r.size} | NOT SCANNED: ${r.error.replace(/\|/g, '/').slice(0, 120)} | | |`
        : `| ${r.state} | ${r.size} | ${r.violations.filter((v) => v.aa).map((v) => `${v.id} (${v.impact}, ${v.nodes.length})`).join(', ') || '0'} | ${r.violations.filter((v) => !v.aa).map((v) => `${v.id} (${v.nodes.length})`).join(', ') || '0'} | ${r.small.join('; ') || '0'} |`,
    ),
    '',
    '## AA violations, node by node',
    '',
    aaRows.length ? '| State | Viewport | Rule | Impact | WCAG tags | Target | Summary |\n|---|---|---|---|---|---|---|\n' + aaRows.map(({ r, v }) => line(r, v)).join('\n') : 'None.',
    '',
    '## Best-practice findings (not WCAG failures), node by node',
    '',
    bpRows.length ? '| State | Viewport | Rule | Impact | Tags | Target | Summary |\n|---|---|---|---|---|---|---|\n' + bpRows.map(({ r, v }) => line(r, v)).join('\n') : 'None.',
    '',
  ].join('\n');
  writeFileSync(AXE_MD, md);
});
