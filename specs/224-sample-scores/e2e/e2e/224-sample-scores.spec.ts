import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { axeViolations, ok } from './support/api';
import { fixture, history, openHistoryAs, SHOTS, signInWithHistory, sizes } from './support/history';
import { beat, caption } from './support/pr-demo';

// #224 · Labeled sample scores in score history, on the deploy-style web export. Account "a" is the
// demo student; "b" is any other student. The accounts service is mocked: "a" gets history 1.1.0 with
// the fixture's four non-crisis entries marked `sample: true`, as the seed tool writes them. Doubles
// as the PR demo: captions are no-ops unless PR_DEMO=1.

const LABEL = 'Sample · not a real session';
const rows = (page: Page) => page.getByTestId(/^history-entry-/);
const axe = async (page: Page) => (await axeViolations(page)).filter((v) => !v.startsWith('region'));

type Entry = (typeof fixture.entries)[number] & { scenario_id?: string };
const samples = (fixture.entries as Entry[])
  .filter((entry) => entry.scenario_id !== 'crisis_risk')
  .map((entry) => ({ ...entry, sample: true }));
const seeded = { ...history(samples), contract_version: '1.1.0' };
const real = (fixture.entries as Entry[]).filter((entry) => entry.scenario_id !== 'crisis_risk').slice(0, 1);

test('AC1 · the demo student sees sample scores, each labeled as sample data', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await caption(page, 'AC1 · the demo student\'s sample scores, each labeled as sample data');
  await signInWithHistory(page, { a: () => ok(seeded) });
  await openHistoryAs(page, 'a');
  await expect(rows(page)).toHaveCount(4);
  for (let index = 0; index < 4; index += 1) {
    const row = rows(page).nth(index);
    await expect(row.getByTestId('history-sample')).toHaveText(LABEL);
    const text = await row.innerText();
    expect(text.indexOf(LABEL)).toBeLessThan(text.search(/\d\.\d \/ 5/));
  }
  await beat(page);
  await page.screenshot({ path: join(SHOTS, '224-sample-desktop.png'), fullPage: true });
  expect(await axe(page)).toEqual([]);
});

test('AC1 · the label also fits a phone screen', async ({ page }) => {
  await page.setViewportSize(sizes.mobile);
  await signInWithHistory(page, { a: () => ok(seeded) });
  await openHistoryAs(page, 'a');
  await expect(rows(page).first().getByTestId('history-sample')).toBeVisible();
  await page.screenshot({ path: join(SHOTS, '224-sample-mobile.png'), fullPage: true });
});

test('AC2 · another student sees only their own scores, with no sample label', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await caption(page, 'AC2 · another student sees none of the demo student\'s samples');
  const api = await signInWithHistory(page, { a: () => ok(seeded), b: () => ok({ ...history(real), contract_version: '1.1.0' }) });
  await openHistoryAs(page, 'b');
  await expect(rows(page)).toHaveCount(1);
  await expect(page.getByText(LABEL)).toHaveCount(0);
  expect(api.calls.filter((c) => c.path === '/v1/scores').map((c) => c.account)).toEqual(['b']);
  await beat(page);
  await page.screenshot({ path: join(SHOTS, '224-other-student-desktop.png'), fullPage: true });
});

test('AC3 · after cleanup, the demo student sees the empty state', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await caption(page, 'AC3 · after cleanup, the demo student\'s history is empty');
  await signInWithHistory(page, { a: () => ok({ ...history([]), contract_version: '1.1.0' }) });
  await openHistoryAs(page, 'a');
  await expect(page.getByTestId('history-empty')).toBeVisible();
  await expect(page.getByText('Complete a practice session to see your scores here.')).toBeVisible();
  await expect(page.getByText(LABEL)).toHaveCount(0);
  await beat(page);
  await page.screenshot({ path: join(SHOTS, '224-after-cleanup-desktop.png'), fullPage: true });
});

test('a real score next to samples is never labeled', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  const mixed = (fixture.entries as Entry[]).map((entry, index) => (index === 1 ? { ...entry, sample: true } : entry));
  await signInWithHistory(page, { a: () => ok({ ...history(mixed), contract_version: '1.1.0' }) });
  await openHistoryAs(page, 'a');
  await expect(rows(page)).toHaveCount(6);
  await expect(page.getByTestId('history-sample')).toHaveCount(1);
  await expect(rows(page).nth(1).getByTestId('history-sample')).toHaveText(LABEL);
});
