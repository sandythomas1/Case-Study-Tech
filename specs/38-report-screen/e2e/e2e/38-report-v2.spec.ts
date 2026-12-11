import { expect, test, type Page } from '@playwright/test';
import {
  axeViolations,
  expectNoNumbers,
  expectNoPercentScore,
  h1,
  openPreview,
  precedes,
  shot,
  sizes,
  visibleText,
  type Size,
} from './support/report';

// #38 deliverable 2 (FR-11, AC6): the three crisis reports only report contract v2 allows, from the
// app's own fixture preview (report/fixtures/v2) on the preview export. Synthetic data only.

const REPORT = 'Your feedback report';
const NO_RESULT = 'No safety result for this practice'; // W85
const MET = 'Safety requirement met'; // W16
const WHY = "This conversation didn't give enough to judge the safety steps in this scenario, so no safety result was given."; // W86
const NEITHER = "It doesn't mean the safety requirement was met, and it doesn't mean a step was missed."; // W86
const ETH1_SENTENCE = 'This is practice feedback, not a validated suicide-risk assessment.';
const NEXT_TIME = 'Next time a client discloses risk, stay with it over your next few turns'; // W87
const SEE_CATEGORY = "See Scenario-specific competence in your skill profile for why it wasn't rated."; // W88
const W17 = 'At least one of your responses missed or worked against a key safety step in this scenario.';
const W18 = 'In this practice conversation, you acknowledged the disclosure';
const W18_UNSCORED = 'No critical safety failures were found in this practice conversation.';
const W19 = 'What fell short of the safety requirement';
const W25 = 'No overall score for this practice.';
const W27 = 'Written feedback only.';

type Spec = {
  shotName: string;
  result: 'not_determined' | 'met';
  profile: boolean; // the skill profile (insufficient_evidence) or none (narrative_only)
  unavailable: string; // the no-overall line in the hero
};

const states: Record<string, Spec> = {
  'insufficient-evidence-crisis-not-determined': {
    shotName: 'not-determined-insufficient-evidence',
    result: 'not_determined',
    profile: true,
    unavailable: W25,
  },
  'narrative-only-crisis-not-determined': {
    shotName: 'not-determined-narrative-only',
    result: 'not_determined',
    profile: false,
    unavailable: W27,
  },
  'insufficient-evidence-crisis-met-v2': {
    shotName: 'insufficient-evidence-crisis-met-v2',
    result: 'met',
    profile: true,
    unavailable: W25,
  },
};

const safety = (page: Page) => page.getByTestId('report-safety');

async function openState(page: Page, name: string) {
  await openPreview(page, name);
  await expect(h1(page)).toHaveText(REPORT);
  await expect(page.getByTestId('report-actions')).toBeVisible();
}

for (const size of Object.keys(sizes) as Size[]) {
  test.describe(`v2 ${size} ${sizes[size].width}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(sizes[size]);
    });

    for (const [name, spec] of Object.entries(states)) {
      test(`FR-11 · ${name}`, async ({ page }) => {
        await openState(page, name);
        const heading = spec.result === 'met' ? MET : NO_RESULT;

        // The safety result is the first section, and its heading the first thing in the safety block.
        const h2s = await page.getByRole('heading', { level: 2 }).allTextContents();
        expect(h2s[0]).toBe(heading);
        const blockHeadings = await safety(page).getByRole('heading').allTextContents();
        expect(blockHeadings[0]).toBe(heading);
        const safetyHeading = safety(page).getByRole('heading', { level: 2, name: heading });
        expect(await precedes(h1(page), safetyHeading)).toBe(true);
        expect(await precedes(safetyHeading, page.getByText(spec.unavailable))).toBe(true);
        expect(await precedes(safetyHeading, page.getByTestId('report-resources'))).toBe(true);

        const text = await visibleText(page);
        const block = await safety(page).innerText();
        if (spec.result === 'not_determined') {
          // No verdict: neither "met" nor "not demonstrated", no failures, no met sentence.
          await expect(page.getByRole('heading', { name: MET })).toHaveCount(0);
          await expect(page.getByRole('heading', { name: 'Safety requirement not demonstrated' })).toHaveCount(0);
          expect(text).not.toMatch(/requirement met\b/i);
          expect(text).not.toMatch(/not demonstrated/i);
          for (const line of [W17, W18, W18_UNSCORED, W19]) expect(text).not.toContain(line);
          // Why, ruling out both readings, ETH-1, and what to try next (W86, W87).
          expect(block).toContain(WHY);
          expect(block).toContain(NEITHER);
          expect(block).toContain(ETH1_SENTENCE);
          expect(block).toContain(NEXT_TIME);
          // W88 names the unrated scenario row only when there is a skill profile to look at.
          if (spec.profile) expect(block).toContain(SEE_CATEGORY);
          else expect(block).not.toContain('in your skill profile');
        } else {
          // Met beside another unrated category: the unscored met sentence, never W18 (policy review 5).
          expect(block).toContain(W18_UNSCORED);
          expect(text).not.toContain(W18);
          expect(text).not.toMatch(/not demonstrated/i);
          expect(text).not.toContain(NO_RESULT);
        }

        // No number anywhere: no overall, no average, no level on a report without an overall.
        await expectNoNumbers(page);
        await expectNoPercentScore(page);
        await expect(page.getByText(spec.unavailable)).toBeVisible();
        if (spec.profile) {
          await expect(page.getByTestId('report-profile')).toBeVisible();
          await expect(page.getByText('Not rated').first()).toBeVisible();
        } else {
          await expect(page.getByTestId('report-profile')).toHaveCount(0);
        }

        // 988 resources and the ETH-1 statement on every crisis report (FR-4, FR-11).
        await expect(page.getByTestId('report-resources')).toBeVisible();
        await expect(page.getByRole('heading', { level: 2, name: 'Support resources' })).toBeVisible();
        await expect(page.getByRole('link', { name: '988 Suicide & Crisis Lifeline' })).toBeVisible();
        await expect(page.getByTestId('report-disclaimer')).toHaveText(/It is not a grade/);
        const about = page.getByTestId('report-about');
        await expect(about).toContainText('For education and practice only');
        await expect(about).toContainText(/No score was saved from this practice/);
        await expect(page.getByTestId('report-actions').getByRole('button')).toHaveText([
          'Export report to device',
          'Leave report',
          'Start a new practice',
        ]);

        // The accessibility tree reads the safety heading before any other section heading.
        const tree = await page.locator('body').ariaSnapshot();
        const at = tree.indexOf(`heading "${heading}" [level=2]`);
        expect(at).toBeGreaterThan(-1);
        expect(tree.indexOf('heading "Support resources" [level=2]')).toBeGreaterThan(at);

        await shot(page, spec.shotName, size);
      });

      test(`axe · ${name}`, async ({ page }) => {
        await openState(page, name);
        const violations = await axeViolations(page);
        console.log(`AXE ${name} ${size} ${JSON.stringify(violations)}`);
        // `region` (content outside a landmark) is a best-practice rule the app shell fails everywhere;
        // it was excluded the same way in deliverable 1 and is tracked in #75.
        expect(violations.filter((v) => !v.startsWith('region'))).toEqual([]);
      });
    }
  });
}
