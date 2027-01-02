import { expect, test, type Page } from '@playwright/test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AxeRun } from './support/axe';
import {
  announcements, composer, DEMEANING, expectAnnounced, expectFocusOn, expectScreen, FlowApi, focused, historyWith, install,
  LIBRARY_TITLE, recordAnnouncements, REPLY, RESULTS, setAccount, sizes, started, tabTo,
} from './support/flow';
import { ok } from './support/api';
import { beat, caption, showTranscript } from './support/pr-demo';
import { STUB, sendTurn, toSession, toSessionAfterTurn } from './support/states';

// #45 PR demo (pr-demo skill): one captioned test per acceptance criterion, in order. It is also a
// normal e2e test: captions are no-ops unless PR_DEMO=1. AC1 is keyboard only after page.goto. The
// strict per-stop focus checks live in 45-keyboard-flow.spec.ts; this walk proves the flow completes.
// AC3 shows the axe results the 45-wcag-axe spec wrote (run it first), read from results/.

const press = (page: Page, key: string) => page.keyboard.press(key);

test('AC1 · the core flow completes with the keyboard only on web', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const flow = new FlowApi();
  flow.scores = () => ok(historyWith(true));
  await install(page, flow);
  await page.goto('/sign-in');
  await page.getByRole('button', { name: STUB }).waitFor();
  await setAccount(page);
  await caption(page, 'AC1 · Keyboard only from here: Tab, Shift+Tab, Enter, Space, Escape', 700);
  await tabTo(page, /Continue with Google/, 'demo sign-in');
  await press(page, 'Enter');
  await expectScreen(page, LIBRARY_TITLE);
  await tabTo(page, /View scenario: Jordan/, 'demo library');
  await beat(page, 250);
  await press(page, 'Enter');
  await expectScreen(page, 'Prepare to meet Jordan');
  await tabTo(page, /^Start in text$/, 'demo preparation');
  await beat(page, 250);
  await press(page, 'Enter');
  await expect(composer(page)).toBeFocused();
  await caption(page, 'AC1 · Focus starts in the message box; Ctrl+Enter sends', 0);
  await page.keyboard.type('What brings you in today?');
  await press(page, 'Control+Enter');
  await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
  await beat(page, 300);
  await caption(page, 'AC1 · End session: the dialog takes focus; Escape gives it back', 0);
  await tabTo(page, /^End session$/, 'demo session', { back: true });
  await press(page, 'Enter');
  await expectFocusOn(page, /^Keep practicing$/, 'Keep practicing');
  await beat(page, 400);
  await press(page, 'Escape');
  await expectFocusOn(page, /^End session$/, 'End session');
  await press(page, 'Enter');
  await expectFocusOn(page, /^Keep practicing$/, 'Keep practicing');
  await press(page, 'Shift+Tab');
  await press(page, 'Enter');
  await expectScreen(page, 'Your feedback report');
  await caption(page, 'AC1 · Report: Export, then Leave report asks first', 0);
  await tabTo(page, /^Export report to device$/, 'demo report');
  await press(page, 'Enter');
  await beat(page, 250);
  await tabTo(page, /^Leave report$/, 'demo report');
  await press(page, 'Enter');
  await expect(page.getByRole('dialog', { name: 'Leave this report?' })).toBeVisible();
  await tabTo(page, /^Leave and view scores$/, 'demo leave dialog', { max: 6 });
  await beat(page, 250);
  await press(page, 'Enter');
  await expectScreen(page, 'Your practice over time');
  await caption(page, 'AC1 · History rows open with Enter; Account → Delete account, cancelled with Escape', 0);
  const row = page.getByRole('button', { name: /^Session 4,/ });
  await tabTo(page, /^Session 4,/, 'demo history');
  await press(page, 'Enter');
  await expect(row).toHaveAttribute('aria-expanded', 'false');
  await beat(page, 250);
  await tabTo(page, /^Account$/, 'demo history');
  await press(page, 'Enter');
  await expectScreen(page, 'Your account');
  await tabTo(page, /^Delete account$/, 'demo account');
  await press(page, 'Enter');
  await expectFocusOn(page, /^Cancel$/, 'Cancel');
  await beat(page, 400);
  await press(page, 'Escape');
  await expectFocusOn(page, /^Delete account$/, 'Delete account');
  expect(flow.count('/v1/account/deletion')).toBe(0);
  await beat(page, 300);
});

test('AC2 · timer warnings, the conduct warning and error states are announced', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await recordAnnouncements(page);
  const flow = new FlowApi();
  flow.start = started(302_000);
  await caption(page, 'AC2 · 5 minutes left: the warning goes to a polite live region', 0);
  await toSession(page, flow);
  await expectAnnounced(page, /\[\|polite\] 5 minutes remaining\./, 'the 5-minute warning');
  await composer(page).fill('What brings you in today?');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
  await caption(page, 'AC2 · Demeaning language: the warning strip is a role="alert"', 0);
  await sendTurn(page, `${DEMEANING}.`);
  await expectAnnounced(page, /\[alert\|[^\]]*\] Please keep language respectful\./, 'the conduct warning');
  await beat(page, 800);
  await caption(page, 'AC2 · Repeated: the session ends and focus moves to the ended card', 0);
  await sendTurn(page, `${DEMEANING} again.`);
  await expect(page.getByTestId('conduct-ended')).toBeVisible();
  await expect.poll(async () => (await focused(page))?.name ?? '').toMatch(/This session has ended/);
  await beat(page, 800);
  const said = (await announcements(page)).filter((line) => !line.startsWith('[log|'));
  await showTranscript(page, '#45 AC2 · what reached a live region in this run', [
    { note: 'Recorded by a MutationObserver on role alert/status and aria-live', label: 'live-region log', body: said.join('\n') },
  ], 1800);
});

test('AC3 · WCAG 2.2 AA review: axe on every screen and state, plus reflow, zoom and text spacing', async ({ page }) => {
  const files = existsSync(RESULTS) ? readdirSync(RESULTS).filter((f) => /^axe-.+\.json$/.test(f)) : [];
  test.skip(files.length === 0, 'run 45-wcag-axe.spec.ts first');
  const runs = files.map((f) => ({ f, run: JSON.parse(readFileSync(join(RESULTS, f), 'utf8')) as AxeRun & { small?: string[] } }));
  const aa = runs.flatMap(({ f, run }) => run.violations.filter((v) => v.aa).map((v) => `${f.replace(/^axe-|\.json$/g, '')}: ${v.id} (${v.impact}) x${v.nodes.length}`));
  const small = runs.flatMap(({ f, run }) => (run.small ?? []).map((t) => `${f}: ${t}`));
  const bp = [...new Set(runs.flatMap(({ run }) => run.violations.filter((v) => !v.aa).map((v) => v.id)))];
  // The manual checks the same spec wrote: 1.4.10 reflow at 320 px, 200% zoom, 1.4.12 text spacing,
  // the session log's height when zoomed, and a 12-turn conversation at both sizes.
  const read = (f: string) => readFileSync(join(RESULTS, f), 'utf8').trim();
  const manual: { check: string; ok: boolean; detail: string }[] = [];
  for (const f of readdirSync(RESULTS)) {
    let m: RegExpMatchArray | null;
    if ((m = f.match(/^(reflow-320|zoom-200)-(session-log|voice-.+-stage)-height\.txt$/))) {
      const px = Number(read(f).match(/(\d+) px tall/)?.[1] ?? 0);
      manual.push({ check: `${m[1]} ${m[2]} height`, ok: px >= 48, detail: `${px} px` });
    } else if ((m = f.match(/^(reflow-320|zoom-200)-(.+)\.txt$/))) {
      manual.push({ check: `${m[1]} ${m[2]}`, ok: read(f) === '(no horizontal overflow)', detail: read(f).split('\n').join('; ') });
    } else if ((m = f.match(/^text-spacing-(.+)\.txt$/))) {
      manual.push({ check: `text-spacing ${m[1]}`, ok: read(f) === '(no clipped text)', detail: read(f).split('\n').join('; ') });
    } else if ((m = f.match(/^long-conversation-(.+)\.txt$/))) {
      const r = JSON.parse(read(f));
      const ok = r.logScrolls && !r.pageScrolls && r.outerScrollers === 0 && r.composerInView && r.lastReplyInView;
      manual.push({ check: `12-turn conversation ${m[1]}`, ok, detail: `log scrolls ${r.logScrolls}, page grows ${r.pageScrolls}, composer in view ${r.composerInView}, newest reply in view ${r.lastReplyInView}` });
    }
  }
  const failed = manual.filter((c) => !c.ok);
  await caption(page, `AC3 · ${runs.length} axe scans: ${aa.length} AA violations · ${manual.length} reflow/zoom/spacing checks: ${failed.length} failures`, 0);
  await showTranscript(page, `#45 AC3 · WCAG 2.2 AA review (axe-core ${runs[0].run.version}, wcag2a/2aa/21a/21aa/22aa)`, [
    {
      note: `${runs.length} scans: 33 states at 1280x800 and 390x844, 8 screens at 320 px reflow and 200% zoom`,
      label: 'WCAG A/AA violations · targets under 24 px · best-practice rules',
      body: `AA violations: ${aa.length ? aa.join('; ') : '0'}\ntargets < 24 px: ${small.length}\nbest-practice (not WCAG failures): ${bp.join(', ') || 'none'}`,
    },
    {
      note: '1.4.10 reflow, 200% zoom, 1.4.12 text spacing and a 12-turn conversation',
      label: `manual checks: ${manual.length - failed.length}/${manual.length} pass`,
      body: manual.map((c) => `${c.ok ? 'PASS' : 'FAIL'}  ${c.check}${c.ok ? '' : `: ${c.detail}`}`).join('\n'),
    },
  ], 0);
  await page.waitForTimeout(process.env.PR_DEMO === '1' ? 4500 : 0);
  expect(aa, 'no WCAG 2.2 A/AA violation in any scan').toEqual([]);
  expect(small, 'no target under 24 px').toEqual([]);
  expect(failed.map((c) => `${c.check}: ${c.detail}`), 'every manual check passes').toEqual([]);
});

test.use({ viewport: sizes.desktop });
