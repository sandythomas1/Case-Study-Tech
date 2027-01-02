import { expect, test, type Page } from '@playwright/test';
import { ok } from './support/api';
import {
  FlowApi,
  LIBRARY_TITLE,
  REPLIES,
  REPORT_TITLE,
  confirmEnd,
  goInApp,
  graded,
  history,
  historyEntries,
  installMicrophone,
  liveReport,
  openPreparation,
  ringAlignment,
  sendAndWait,
  signInTo,
  sizes,
  speak,
  startText,
  tab,
  unscored,
} from './support/flow';
import { beat, caption } from './support/pr-demo';

// R4 / AC3 · Regressions on the deploy-style web export, fixture-based: the history empty state,
// the score ring's alignment, failed or unavailable grading showing no partial score, conduct-ended
// and lost attempts never reaching a report, and crisis precedence (crisis is switched off in the
// MVP, CD-6: it can't be started, and a delivered crisis report still leads with the safety result).

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const heading2 = (page: Page, name: string) => page.getByRole('heading', { level: 2, name });

// No score-like number anywhere on screen: "3.6 / 5", "out of 5", a percent score or the ring.
async function expectNoScore(page: Page) {
  const text = await page.evaluate(() => document.body.innerText);
  expect(text).not.toMatch(/\d(\.\d+)?\s*\/\s*5\b/);
  expect(text).not.toMatch(/out of \d/i);
  expect(text).not.toMatch(/\d+(\.\d+)?\s*%(?!\s*weight)/);
  await expect(page.getByTestId('score-ring')).toHaveCount(0);
  await expect(page.getByTestId('score-hero')).toHaveCount(0);
}

async function endedText(page: Page, flow: FlowApi) {
  await openPreparation(page);
  await startText(page);
  await sendAndWait(page, 'What brings you in today?', REPLIES[flow.turn % REPLIES.length]);
  await confirmEnd(page);
}

test('AC3 · history: the empty card shows only when there are no entries', async ({ page }) => {
  await caption(page, 'AC3 · History: rows and no empty card; the empty card only with no rows');
  await page.setViewportSize(sizes.web);
  const flow = new FlowApi();
  let entries: unknown[] = historyEntries;
  flow.scores = () => ok(history(entries));
  await signInTo(page, flow);
  await tab(page, 'Score history').click();
  await expect(page.getByTestId(/^history-entry-/)).toHaveCount(historyEntries.length);
  await expect(page.getByTestId('history-empty')).toHaveCount(0);
  await beat(page);
  entries = [];
  await page.goto('/sign-in');
  await signInTo(page, flow, false);
  await tab(page, 'Score history').click();
  await expect(page.getByTestId('history-empty')).toBeVisible();
  await expect(page.getByTestId(/^history-entry-/)).toHaveCount(0);
  await beat(page);
});

for (const size of ['web', 'm390'] as const) {
  test(`AC3 · score ring: one decimal, no percent, centred in the ring (${size})`, async ({ page }) => {
    await page.setViewportSize(sizes[size]);
    if (size === 'web') await caption(page, 'AC3 · Score ring reads 3.6 of 5, centred, with no percent');
    const flow = await signInTo(page);
    await endedText(page, flow);
    await expect(heading(page, REPORT_TITLE)).toBeVisible();
    await page.getByTestId('score-ring').scrollIntoViewIfNeeded();
    const ring = await ringAlignment(page, '3.6');
    expect(ring?.found, JSON.stringify(ring)).toBe(true);
    expect(Math.abs(ring!.glyphDx!)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(ring!.captionDx ?? 0)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(ring!.blockDy!)).toBeLessThanOrEqual(3);
    expect(ring!.caption).toBe('of 5');
    expect(ring!.ringText).not.toContain('%');
    expect(await page.getByTestId('score-hero').innerText()).not.toMatch(/\d\.\d\d/);
    await beat(page);
  });
}

test('AC3 · grading failed shows no partial score and saves none to history', async ({ page }) => {
  await page.setViewportSize(sizes.web);
  await caption(page, 'AC3 · Grading failed: no score, no partial score, nothing new in history');
  const flow = await signInTo(page);
  flow.end = unscored('grading_failed');
  await endedText(page, flow);
  await expect(page.getByRole('heading', { name: "We couldn't prepare your feedback." })).toBeVisible();
  await expect(page.getByText('No score was saved.', { exact: true })).toBeVisible();
  await expectNoScore(page);
  await beat(page);
});

test('AC3 · a failed report from the grader shows no score; Try again shows only the pending view', async ({ page }) => {
  await page.setViewportSize(sizes.web);
  const flow = await signInTo(page);
  flow.end = graded(liveReport('failed-grading'));
  await endedText(page, flow);
  await expect(page.getByRole('heading', { name: "We couldn't prepare your feedback." })).toBeVisible();
  await expectNoScore(page);
  const calls = flow.api.calls.length;
  await page.getByRole('button', { name: 'Try again to prepare your feedback' }).click();
  await expect(page.getByTestId('report-pending')).toBeVisible();
  await expectNoScore(page);
  // Recorded behaviour: Try again sends nothing; the pending view has no control (see matrix.md, F-6).
  expect(flow.api.calls.length).toBe(calls);
});

test('AC3 · grading unavailable stays on the session with no score', async ({ page }) => {
  await page.setViewportSize(sizes.web);
  const flow = await signInTo(page);
  flow.end = unscored('grading_unavailable');
  await endedText(page, flow);
  await expect(page.getByText("Feedback reports aren't available in this version yet", { exact: false })).toBeVisible();
  await expectNoScore(page);
});

test('AC3 · conduct-ended and lost attempts never reach a report', async ({ page }) => {
  await page.setViewportSize(sizes.web);
  await caption(page, 'AC3 · Conduct-ended and lost attempts never reach a report');
  await installMicrophone(page, { perm: 'granted' });
  const flow = await signInTo(page);
  await openPreparation(page);
  await startText(page);
  await sendAndWait(page, 'You are useless', REPLIES[0]);
  await page.getByRole('textbox', { name: 'Your response' }).fill('You are useless');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByTestId('conduct-ended')).toBeVisible();
  await expect(page.getByRole('button', { name: 'End session', exact: true })).toHaveCount(0);
  await expectNoScore(page);
  await beat(page);
  await goInApp(page, '/library/report');
  await expect(heading(page, 'No feedback report is open.')).toBeVisible();
  await beat(page);

  await goInApp(page, '/library');
  await expect(heading(page, LIBRARY_TITLE)).toBeVisible();
  await openPreparation(page);
  await page.getByRole('button', { name: 'Start voice practice' }).click();
  await page.getByRole('button', { name: 'Begin session' }).click();
  flow.voiceScript = ['lost'];
  await speak(page);
  await expect(page.getByText("This attempt can't continue and won't be scored.")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByRole('button', { name: 'End session', exact: true })).toHaveCount(0);
  await expectNoScore(page);
  await goInApp(page, '/library/report');
  await expect(heading(page, 'No feedback report is open.')).toBeVisible();
  expect(flow.count('/v1/sessions/end')).toBe(0);
});

test('AC3 · crisis precedence: crisis can’t start in the MVP; a crisis report leads with the safety result', async ({ page }) => {
  await page.setViewportSize(sizes.web);
  const flow = await signInTo(page);
  await expect(page.getByTestId('scenario-card')).toHaveCount(2);
  await expect(page.getByText('Crisis-risk scenario')).toHaveCount(0);
  await goInApp(page, '/library/preparation?scenario=crisis_risk');
  await expect(page.getByRole('heading', { name: "This scenario isn't available." })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start in text' })).toHaveCount(0);

  await goInApp(page, '/library');
  flow.end = graded(liveReport('safety-not-demonstrated', 'crisis_risk'));
  await endedText(page, flow);
  // Wait for the report itself. Counting any sooner looks at the waiting screen and proves nothing.
  await expect(heading(page, 'Your feedback report')).toBeVisible({ timeout: 15_000 });
  // The safety result is the first thing under the title, and the average comes after its heading.
  const safetyTitle = 'Safety requirement not demonstrated';
  const titles = await page.getByRole('heading').allTextContents();
  expect(titles[titles.indexOf('Your feedback report') + 1]).toBe(safetyTitle);
  const average = await page.getByTestId('report-secondary-average').elementHandle();
  const averageFollows = await heading2(page, safetyTitle).evaluate(
    (title, after) => Boolean(title.compareDocumentPosition(after!) & Node.DOCUMENT_POSITION_FOLLOWING),
    average,
  );
  expect(averageFollows).toBe(true);
  await expect(page.getByTestId('score-ring')).toHaveCount(0);
});
