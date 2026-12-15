import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { axeViolations, ok } from './support/api';
import { fixture, history, openHistoryAs, SHOTS, signInWithHistory, sizes, TITLE } from './support/history';
import { beat, caption } from './support/pr-demo';

// #41 · Score history on the deploy-style web export. Synthetic accounts "a" (six sessions from the
// contract fixture) and "b" (none), with the accounts service mocked. Doubles as the PR demo:
// captions are no-ops unless PR_DEMO=1.

const rows = (page: import('@playwright/test').Page) => page.getByTestId(/^history-entry-/);
// `region` (content outside a landmark) is a best-practice rule the app shell fails on every screen
// (#38 filters it the same way). Every WCAG A and AA rule must pass.
const axe = async (page: import('@playwright/test').Page) => (await axeViolations(page)).filter((v) => !v.startsWith('region'));

test('AC1 · each student sees only their own scores', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await caption(page, 'AC1 · each student sees only their own scores');
  const api = await signInWithHistory(page, { a: () => ok(fixture) });
  await openHistoryAs(page, 'a');
  await expect(rows(page)).toHaveCount(6);
  const calls = api.calls.filter((c) => c.path === '/v1/scores');
  expect(calls.map((c) => [c.method, c.account])).toEqual([['GET', 'a']]);
  await beat(page);
  await page.screenshot({ path: join(SHOTS, '41-history-desktop.png'), fullPage: true });
  await expect(page.getByText('Session 6', { exact: true })).toBeVisible();
  await expect(page.getByText('Crisis-risk scenario with Riley').first()).toBeVisible();
  expect(await axe(page)).toEqual([]);
});

test('AC2 · the empty card shows only with zero scores', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await caption(page, 'AC2 · the empty card shows only when there are no scores');
  await signInWithHistory(page, { b: () => ok(history([])) });
  await openHistoryAs(page, 'b');
  await expect(page.getByTestId('history-empty')).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await beat(page);
  await page.screenshot({ path: join(SHOTS, '41-history-empty-desktop.png'), fullPage: true });
  expect(await axe(page)).toEqual([]);
  await page.getByRole('button', { name: 'Browse scenarios' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'What would you like to practice?' })).toBeVisible();
});

test('AC3 · scores only: no conversation, replay, date or percent', async ({ page }) => {
  await page.setViewportSize(sizes.mobile);
  await caption(page, 'AC3 · scores only: no conversation, replay, date or percent');
  await signInWithHistory(page, { a: () => ok(fixture) });
  await openHistoryAs(page, 'a');
  // The intro itself says what is never kept ("without transcripts, dates, or replay").
  const text = (await page.locator('body').innerText()).replace('Review retained scores without transcripts, dates, or replay.', '');
  expect(text).not.toMatch(/%|2026|Nov\b|\d{1,2}:\d{2}|\d{1,2}\/\d{1,2}|\bago\b|today|yesterday|replay|transcript|quote|turn \d/i);
  const crisis = rows(page).nth(3);
  await crisis.getByRole('button').click();
  await expect(crisis.getByTestId('history-categories')).toBeVisible();
  const order = await crisis.innerText();
  expect(order.indexOf('Safety requirement not demonstrated')).toBeLessThan(order.indexOf('2.1 / 5'));
  await crisis.scrollIntoViewIfNeeded();
  await beat(page);
  await page.screenshot({ path: join(SHOTS, '41-history-mobile.png'), fullPage: true });
  await page.getByRole('button', { name: 'Start a new practice' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'What would you like to practice?' })).toBeVisible();
});

test('a deploy build refuses a synthetic history', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await signInWithHistory(page, { a: () => ok({ ...fixture, synthetic: true }) });
  await openHistoryAs(page, 'a');
  await expect(page.getByText("We couldn't load your score history.")).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
});

test('a failed read shows an error, never the empty card, and recovers', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  let fail = true;
  await signInWithHistory(page, { a: () => (fail ? { status: 503, body: { detail: 'unavailable' } } : ok(fixture)) });
  await openHistoryAs(page, 'a');
  await expect(page.getByText("We couldn't load your score history.")).toBeVisible();
  await expect(page.getByTestId('history-empty')).toHaveCount(0);
  await page.screenshot({ path: join(SHOTS, '41-history-error-desktop.png'), fullPage: true });
  fail = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(rows(page)).toHaveCount(6);
  await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
});
