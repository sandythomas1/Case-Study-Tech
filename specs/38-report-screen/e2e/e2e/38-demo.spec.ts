import { expect, test, type Page } from '@playwright/test';
import { beat, caption } from './support/pr-demo';
import { h1, openPreview } from './support/report';

// #38 PR demo: one captioned test per acceptance criterion, on the preview export (synthetic fixtures,
// synthetic account, mocked APIs). Each state needs a fresh in-app open, because the report reads its
// document once; the sign-in stub flashes between states.
const REPORT = 'Your feedback report';

async function show(page: Page, name: string, title: string) {
  await openPreview(page, name);
  await expect(h1(page)).toHaveText(title);
}

test('AC1 · every report state renders from the v1 fixtures', async ({ page }) => {
  await caption(page, 'AC1 · Scored report: overall, ring "of 5", six categories with level + label', 0);
  await show(page, 'scored-standard', REPORT);
  await expect(page.getByTestId('score-hero')).toContainText('3.6/5');
  await beat(page, 1000);
  await caption(page, 'AC1 · Pending: no score until the report is ready (crisis attempt shows 988)', 0);
  await show(page, 'pending', 'A moment for reflection.');
  await beat(page, 1000);
  await caption(page, 'AC1 · Failed grading: says no score was saved and offers Try again', 0);
  await show(page, 'failed-grading', "We couldn't prepare your feedback.");
  await beat(page, 1000);
});

test('AC2 · no fabricated score when the report carries none', async ({ page }) => {
  await caption(page, 'AC2 · Insufficient evidence: no overall, no levels, "Not rated" with a reason', 0);
  await show(page, 'insufficient-evidence', REPORT);
  await expect(page.getByTestId('score-ring')).toHaveCount(0);
  await expect(page.getByText(/\d\s*\/\s*5/)).toHaveCount(0);
  await beat(page, 800);
  await page.getByTestId('report-profile').scrollIntoViewIfNeeded();
  await beat(page, 1000);
});

test('AC3 · the crisis safety result leads; the average is secondary', async ({ page }) => {
  await caption(page, 'AC3 · Crisis: the safety result comes first; the 2.1 / 5 average sits inside it, secondary', 0);
  await show(page, 'safety-not-demonstrated', REPORT);
  await expect(page.getByRole('heading', { level: 2 }).first()).toHaveText('Safety requirement not demonstrated');
  await expect(page.getByTestId('report-secondary-average')).toContainText('2.1 / 5');
  await expect(page.getByTestId('score-hero')).toHaveCount(0);
  await beat(page, 1700);
});

test('AC4 · evidence, export notice and the leave dialog', async ({ page }) => {
  await caption(page, 'AC4 · Turn-cited evidence, limitations and provenance; nothing is stored', 0);
  await show(page, 'scored-standard', REPORT);
  await page.getByTestId('report-about').scrollIntoViewIfNeeded();
  await expect(page.getByTestId('report-strengths')).toContainText('You · turn 3:');
  await beat(page, 1000);
  await caption(page, 'AC4 · Export says it isn\'t available yet; Leave asks first, with the right body', 0);
  const exportButton = page.getByTestId('report-actions').getByRole('button', { name: 'Export report to device' });
  await exportButton.scrollIntoViewIfNeeded();
  await exportButton.click();
  await expect(page.getByText("Exporting isn't available in this version yet.")).toBeVisible();
  await beat(page, 700);
  await page.getByTestId('report-actions').getByRole('button', { name: 'Leave report' }).click();
  await expect(page.getByRole('dialog')).toContainText('Overall and category scores stay in score history.');
  await beat(page, 1200);
});

test('AC7 · overall is one decimal out of 5, never a percent (1.0 and 5.0)', async ({ page }) => {
  await caption(page, 'AC7 · Lowest overall: 1.0 /5 and "of 5" in the ring, no percent', 0);
  await show(page, 'scored-lowest', REPORT);
  await expect(page.getByTestId('score-hero')).toContainText('1.0/5');
  await beat(page, 1000);
  await caption(page, 'AC7 · Highest overall: 5.0 /5, no percent', 0);
  await show(page, 'scored-highest', REPORT);
  await expect(page.getByTestId('score-hero')).toContainText('5.0/5');
  await expect(page.getByTestId('score-hero')).not.toContainText('%');
  await beat(page, 1000);
});
