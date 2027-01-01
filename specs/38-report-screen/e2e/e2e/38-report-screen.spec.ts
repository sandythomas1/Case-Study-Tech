import { expect, test, type Page } from '@playwright/test';
import {
  axeViolations,
  expectNoNumbers,
  expectNoPercentScore,
  goInApp,
  h1,
  openPreview,
  precedes,
  ringAlignment,
  shot,
  sizes,
  visibleText,
  type Size,
} from './support/report';

// #38 feedback report screen, on the preview export (EXPO_PUBLIC_REPORT_PREVIEW=1, synthetic env).
// Every report comes from the app's own fixture preview (report/fixtures/v1 and preview.ts).

type Spec = {
  h1: string;
  kind: 'report' | 'card';
  overall?: string; // the primary overall in the hero
  average?: string; // the secondary average inside the safety block
  safety?: 'met' | 'not';
  levels?: boolean; // category levels and the radar shown
  profile?: boolean; // the skill profile card shown at all
  mi?: boolean;
  saved?: boolean;
  lines?: string[]; // lines the card must show
  absent?: string[]; // lines it must not show
  resources?: boolean; // a card that shows the 988 support resources
};

const REPORT = 'Your feedback report';
const W75 = 'No score was saved.';
const W77 = "Your conversation is still here for now, so you can try again. It isn't saved and is cleared when you leave.";
const W78 = "Your conversation can't be scored. It isn't saved and is cleared when you leave.";
const W79 = "Your conversation has been cleared and wasn't saved.";
const W18 = 'In this practice conversation, you acknowledged the disclosure';
const W18_UNSCORED = 'No critical safety failures were found in this practice conversation. This is practice feedback, not a validated suicide-risk assessment.';

const states: Record<string, Spec> = {
  pending: { h1: 'A moment for reflection.', kind: 'card', lines: ['Session complete', 'Preparing your feedback.'], resources: true },
  'scored-standard': { h1: REPORT, kind: 'report', overall: '3.6', levels: true, profile: true, saved: true },
  'scored-resistant': { h1: REPORT, kind: 'report', overall: '3.6', levels: true, profile: true, mi: true, saved: true },
  'scored-crisis-met': { h1: REPORT, kind: 'report', overall: '3.8', safety: 'met', levels: true, profile: true, saved: true, lines: [W18], absent: [W18_UNSCORED] },
  'scored-lowest': { h1: REPORT, kind: 'report', overall: '1.0', levels: true, profile: true, saved: true },
  'scored-highest': { h1: REPORT, kind: 'report', overall: '5.0', levels: true, profile: true, saved: true },
  'safety-not-demonstrated': { h1: REPORT, kind: 'report', average: '2.1', safety: 'not', levels: true, profile: true, saved: true },
  'safety-not-demonstrated-no-average': { h1: REPORT, kind: 'report', safety: 'not', profile: true, saved: false },
  'insufficient-evidence': { h1: REPORT, kind: 'report', profile: true, mi: true, saved: false },
  'insufficient-evidence-crisis': { h1: REPORT, kind: 'report', safety: 'met', profile: true, saved: false, lines: [W18_UNSCORED], absent: [W18] },
  'narrative-only': { h1: REPORT, kind: 'report', profile: false, saved: false },
  'narrative-only-crisis-met': { h1: REPORT, kind: 'report', safety: 'met', profile: false, saved: false, lines: [W18_UNSCORED], absent: [W18] },
  'narrative-only-crisis-not-demonstrated': { h1: REPORT, kind: 'report', safety: 'not', profile: false, saved: false },
  'failed-grading': { h1: "We couldn't prepare your feedback.", kind: 'card', lines: ['Feedback unavailable', W75, W77] },
  'failed-grading-cleared': { h1: "We couldn't prepare your feedback.", kind: 'card', lines: [W75, W79] },
  'failed-timeout': { h1: 'Preparing your feedback took too long.', kind: 'card', lines: [W75, W77] },
  'failed-connectivity': { h1: "We couldn't connect to prepare your feedback. Check your internet connection.", kind: 'card', lines: [W75, W77] },
  'failed-evidence-check': { h1: "We couldn't match your feedback to your conversation.", kind: 'card', lines: [W75, W77] },
  'failed-persona': { h1: "The simulated client stopped responding, so the conversation couldn't finish.", kind: 'card', lines: [W75, W78] },
  'failed-speech': { h1: "Voice stopped working, and the practice couldn't continue in text.", kind: 'card', lines: [W75, W79] },
  'failed-conduct': { h1: 'This session has ended. No score was generated or saved.', kind: 'card', lines: ['Session ended'] },
  'failed-lost-content': { h1: "This attempt can't continue and won't be scored.", kind: 'card', lines: [W75], resources: true },
  'refused-version': {
    h1: "We couldn't show your feedback in this version of the app.",
    kind: 'card',
    lines: ['If a score was saved, it will appear in your score history.'],
    absent: [W79, W75],
  },
};

async function expectFocusOnH1(page: Page, title: string) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.activeElement;
        const level1 = el && (el.tagName === 'H1' || (el.getAttribute('role') === 'heading' && el.getAttribute('aria-level') === '1'));
        return level1 ? el.textContent : null;
      }),
    )
    .toBe(title);
}

const h2s = (page: Page) => page.getByRole('heading', { level: 2 }).allTextContents();

for (const size of Object.keys(sizes) as Size[]) {
  test.describe(`${size} ${sizes[size].width}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(sizes[size]);
    });

    for (const [name, spec] of Object.entries(states)) {
      test(`AC1 · ${name}`, async ({ page }) => {
        await openPreview(page, name);
        await expect(h1(page)).toHaveText(spec.h1);
        await expectFocusOnH1(page, spec.h1);
        await expectNoPercentScore(page);
        const text = await visibleText(page);
        // Eyebrows are upper-cased by CSS, so innerText compares without case.
        for (const line of spec.lines ?? []) expect(text.toLowerCase()).toContain(line.toLowerCase());
        for (const line of spec.absent ?? []) expect(text.toLowerCase()).not.toContain(line.toLowerCase());

        if (spec.kind === 'card') {
          await expectNoNumbers(page);
          await expect(page.getByTestId('report-top-bar')).toHaveCount(0);
          await expect(page.getByText('What you handled well')).toHaveCount(0);
          if (spec.resources) {
            await expect(page.getByRole('heading', { level: 2, name: 'Support resources' })).toBeVisible();
            await expect(page.getByRole('link', { name: '988 Suicide & Crisis Lifeline' })).toBeVisible();
          } else {
            await expect(page.getByRole('link', { name: '988 Suicide & Crisis Lifeline' })).toHaveCount(0);
          }
        } else {
          const headings = await h2s(page);
          // Header, then the safety result first on a crisis report (AC3).
          if (spec.safety) {
            expect(headings[0]).toBe(spec.safety === 'met' ? 'Safety requirement met' : 'Safety requirement not demonstrated');
            await expect(page.getByTestId('report-resources')).toBeVisible();
            await expect(page.getByRole('link', { name: '988 Suicide & Crisis Lifeline' })).toBeVisible();
          } else {
            await expect(page.getByTestId('report-safety')).toHaveCount(0);
            await expect(page.getByTestId('report-resources')).toHaveCount(0);
          }
          // Overall: one decimal out of 5, from the report (AC7, SCO-9).
          if (spec.overall) {
            const hero = page.getByTestId('score-hero');
            await expect(hero).toContainText(`${spec.overall}/5`);
            await expect(hero.getByLabel(`${spec.overall} out of 5`)).toHaveCount(1);
            await expect(page.getByTestId('score-ring')).toHaveCount(1);
            const ring = await ringAlignment(page, spec.overall);
            console.log(`RING ${name} ${size} ${JSON.stringify(ring)}`);
            expect(ring?.found).toBe(true);
            expect(ring!.ringText).not.toContain('%');
            expect(ring!.caption).toBe('of 5');
            expect(Math.abs(ring!.glyphDx!)).toBeLessThanOrEqual(2);
            expect(Math.abs(ring!.captionDx!)).toBeLessThanOrEqual(2);
            expect(Math.abs(ring!.blockDy!)).toBeLessThanOrEqual(4);
          } else {
            await expect(page.getByTestId('score-ring')).toHaveCount(0);
          }
          if (spec.average) {
            const average = page.getByTestId('report-secondary-average');
            await expect(average).toHaveText(`Numeric average: ${spec.average} / 5 · secondary to the safety result`);
            await expect(page.getByTestId('report-safety').getByTestId('report-secondary-average')).toHaveCount(1);
          }
          // No number the report doesn't carry (AC2, SCO-3).
          if (!spec.overall && !spec.average) await expectNoNumbers(page);
          if (spec.profile) await expect(page.getByTestId('report-profile')).toBeVisible();
          else await expect(page.getByTestId('report-profile')).toHaveCount(0);
          if (spec.levels) {
            await expect(page.getByText('All six categories rated')).toBeVisible();
            await expect(page.getByText('Category profile, rated 1–5')).toBeVisible();
          } else {
            await expect(page.getByText('All six categories rated')).toHaveCount(0);
          }
          if (spec.mi) await expect(page.getByText(/selected motivational interviewing principles/)).toBeVisible();
          else await expect(page.getByText(/selected motivational interviewing principles/)).toHaveCount(0);
          // Disclaimer, limitations, the score-saved line, provenance and ETH-1 (AC4, FR-5).
          await expect(page.getByTestId('report-disclaimer')).toHaveText(/It is not a grade/);
          const about = page.getByTestId('report-about');
          await expect(about).toContainText('Rubric version');
          await expect(about).toContainText(/Based on \d+ messages? in your conversation/);
          await expect(about).toContainText('Feedback written by AI');
          await expect(about).toContainText('For education and practice only');
          await expect(about).toContainText(spec.saved ? /saved in your score history/ : /No score was saved from this practice/);
          // Evidence quotes carry their speaker and turn.
          await expect(page.getByRole('listitem').filter({ hasText: /· turn \d+: "/ }).first()).toBeVisible();
          // Actions in order.
          const actions = page.getByTestId('report-actions').getByRole('button');
          await expect(actions).toHaveText(['Export report to device', 'Leave report', 'Start a new practice']);
          await expect(page.getByTestId('report-top-bar').getByRole('button', { name: 'Back', exact: true })).toBeVisible();
        }
        await shot(page, name, size);
      });
    }

    test('AC3 · the safety result comes before the average in DOM, accessibility and screen order', async ({ page }) => {
      await openPreview(page, 'safety-not-demonstrated');
      const safetyHeading = page.getByRole('heading', { level: 2, name: 'Safety requirement not demonstrated' });
      const average = page.getByTestId('report-secondary-average');
      const profile = page.getByTestId('report-profile');
      expect(await precedes(h1(page), safetyHeading)).toBe(true);
      expect(await precedes(safetyHeading, average)).toBe(true);
      expect(await precedes(average, profile)).toBe(true);
      // Nothing numeric precedes the safety heading.
      const before = await safetyHeading.evaluate((heading) => {
        const out: string[] = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const node = walker.currentNode;
          if (heading.contains(node)) break;
          if ((node.parentElement as HTMLElement).offsetParent !== null) out.push(node.textContent ?? '');
        }
        return out.join(' | ');
      });
      expect(before).not.toMatch(/\d(\.\d)?\s*\/\s*5|Numeric average/);
      // The accessibility tree reads the safety h2 before the average.
      const tree = await page.locator('body').ariaSnapshot();
      const at = tree.indexOf('heading "Safety requirement not demonstrated" [level=2]');
      const avg = tree.indexOf('Numeric average: 2.1 / 5');
      console.log(`ARIA order safety=${at} average=${avg}`);
      expect(at).toBeGreaterThan(-1);
      expect(avg).toBeGreaterThan(at);
      // On screen: the safety card is the first card, the average inside it under the heading.
      const [s, a, p] = [await safetyHeading.boundingBox(), await average.boundingBox(), await profile.boundingBox()];
      expect(a!.y).toBeGreaterThan(s!.y);
      expect(p!.y).toBeGreaterThan(a!.y);
      await expect(page.getByTestId('score-hero')).toHaveCount(0);
    });

    test('AC3 · crisis met: the safety h2 precedes the overall hero', async ({ page }) => {
      await openPreview(page, 'scored-crisis-met');
      const safety = page.getByRole('heading', { level: 2, name: 'Safety requirement met' });
      expect(await precedes(safety, page.getByTestId('score-hero'))).toBe(true);
      const [s, hero] = [await safety.boundingBox(), await page.getByTestId('score-hero').boundingBox()];
      expect(hero!.y).toBeGreaterThan(s!.y);
    });
  });
}

const dialog = (page: Page) => page.getByRole('dialog');
const SAVED = "Your written feedback and examples won't be available again. Overall and category scores stay in score history.";
const SAVED_CRISIS =
  "Your written feedback and examples won't be available again. Your safety result, overall and category scores stay in score history.";
const NOT_SAVED = "Your written feedback and examples won't be available again. No score was saved from this practice.";
const EXPORT_NOTICE = "Exporting isn't available in this version yet.";

test.describe('AC4 · leave dialog and export', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(sizes.desktop);
  });

  test('the back arrow opens the dialog with the saved body; Keep reading returns focus', async ({ page }) => {
    await openPreview(page, 'scored-standard');
    const back = page.getByTestId('report-top-bar').getByRole('button', { name: 'Back', exact: true });
    await back.click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByRole('heading', { name: 'Leave this report?' })).toBeVisible();
    await expect(dialog(page)).toContainText(SAVED);
    await expect(dialog(page).getByRole('button')).toHaveText(['Export report', 'Leave and view scores', 'Keep reading']);
    await shot(page, 'leave-dialog-saved', 'desktop');
    await dialog(page).getByRole('button', { name: 'Keep reading' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(back).toBeFocused();
    await expect(h1(page)).toHaveText(REPORT);
  });

  test('Leave on a saved crisis report names the safety result', async ({ page }) => {
    await openPreview(page, 'safety-not-demonstrated');
    await page.getByTestId('report-actions').getByRole('button', { name: 'Leave report' }).click();
    await expect(dialog(page)).toContainText(SAVED_CRISIS);
    await shot(page, 'leave-dialog-saved-crisis', 'desktop');
  });

  test('Leave on a report with no saved score says so, and the dialog export shows the notice', async ({ page }) => {
    await openPreview(page, 'narrative-only');
    const leave = page.getByTestId('report-actions').getByRole('button', { name: 'Leave report' });
    await leave.click();
    await expect(dialog(page)).toContainText(NOT_SAVED);
    await expect(dialog(page)).not.toContainText('stay in score history');
    const exportButton = dialog(page).getByRole('button', { name: 'Export report' });
    await exportButton.click();
    await expect(dialog(page).getByText(EXPORT_NOTICE)).toBeVisible();
    await expect(dialog(page).getByRole('status').filter({ hasText: EXPORT_NOTICE })).toHaveCount(1);
    await expect(exportButton).toBeFocused();
    await shot(page, 'leave-dialog-not-saved-export-notice', 'desktop');
    await page.keyboard.press('Escape');
  });

  test('browser Back opens the same dialog instead of leaving (REP-2)', async ({ page }) => {
    await openPreview(page, 'scored-standard');
    await expectFocusOnH1(page, REPORT);
    // Wait until the router has taken over the pushed history entry (its own id), as after a real link.
    await expect.poll(() => page.evaluate(() => JSON.stringify(history.state))).toMatch(/"id":"[^"]+:\d+"/);
    await page.goBack();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page)).toContainText(SAVED);
    await expect(page).toHaveURL(/\/library\/report\?preview=scored-standard$/);
    await expect(h1(page).filter({ hasText: REPORT })).toHaveCount(1);
    await dialog(page).getByRole('button', { name: 'Keep reading' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByTestId('report-top-bar').getByRole('button', { name: 'Back', exact: true })).toBeFocused();
  });

  test('Start a new practice asks first, with its own confirm label', async ({ page }) => {
    await openPreview(page, 'scored-standard');
    await page.getByTestId('report-actions').getByRole('button', { name: 'Start a new practice' }).click();
    await expect(dialog(page).getByRole('button', { name: 'Leave and start a new practice' })).toBeVisible();
    await expect(dialog(page).getByRole('button', { name: 'Leave and view scores' })).toHaveCount(0);
  });

  test('confirming Leave and view scores goes to score history', async ({ page }) => {
    await openPreview(page, 'scored-standard');
    await page.getByTestId('report-actions').getByRole('button', { name: 'Leave report' }).click();
    await dialog(page).getByRole('button', { name: 'Leave and view scores' }).click();
    await expect(page).toHaveURL(/\/history$/);
    await expect(page.getByText('Reflects the client')).toHaveCount(0);
  });

  test('Export on the report shows the not-available notice and keeps focus', async ({ page }) => {
    await openPreview(page, 'scored-standard');
    const exportButton = page.getByTestId('report-actions').getByRole('button', { name: 'Export report to device' });
    await exportButton.click();
    await expect(page.getByRole('status').filter({ hasText: EXPORT_NOTICE })).toBeVisible();
    await expect(exportButton).toBeFocused();
    await expect(dialog(page)).toHaveCount(0);
    await shot(page, 'export-notice', 'desktop');
  });

  test('Try again on a failed report shows the pending state', async ({ page }) => {
    await openPreview(page, 'failed-grading');
    await page.getByRole('button', { name: 'Try again to prepare your feedback' }).click();
    await expect(h1(page)).toHaveText('A moment for reflection.');
    await expectFocusOnH1(page, 'A moment for reflection.');
  });

  test('a report holds nothing in web storage (FR-7)', async ({ page }) => {
    await openPreview(page, 'scored-standard');
    const stored = await page.evaluate(() => ({
      local: Object.keys(localStorage).map((k) => `${k}=${localStorage.getItem(k)}`).join(';'),
      session: Object.keys(sessionStorage).map((k) => `${k}=${sessionStorage.getItem(k)}`).join(';'),
      cookie: document.cookie,
    }));
    expect(`${stored.local}${stored.session}${stored.cookie}`).not.toMatch(/Reflects|weighing|3\.6|feedback/i);
  });
});

test.describe('AC4 · axe', () => {
  for (const size of Object.keys(sizes) as Size[]) {
    for (const name of ['scored-standard', 'safety-not-demonstrated', 'failed-grading']) {
      test(`axe ${name} ${size}`, async ({ page }) => {
        await page.setViewportSize(sizes[size]);
        await openPreview(page, name);
        // Wait for the state to render before scanning (an earlier harness version could scan too soon).
        await expect(h1(page)).toHaveText(states[name].h1);
        await expectFocusOnH1(page, states[name].h1);
        if (states[name].kind === 'report') await expect(page.getByTestId('report-actions')).toBeVisible();
        const violations = await axeViolations(page);
        console.log(`AXE ${name} ${size} ${JSON.stringify(violations)}`);
        expect.soft(violations.filter((v) => !v.startsWith('region'))).toEqual([]);
      });
    }
  }
});

test('no report open: /library/report without a preview name', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await openPreview(page, 'no-such-fixture');
  await expect(h1(page)).toHaveText('No feedback report is open.');
});
