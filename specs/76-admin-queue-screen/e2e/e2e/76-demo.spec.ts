import { expect, test } from '@playwright/test';
import { axeViolations } from './support/api';
import { button, chooseFilter, entryLink, focused, install, openAccount, openQueue, rowOf, rows, visitInApp } from './support/admin';
import { caption } from './support/pr-demo';

// #76 · the PR demo: one captioned scene per acceptance criterion. Captions and pauses are no-ops
// unless PR_DEMO=1. Mocked responses, synthetic names and example.com emails only (AC5).
const maria = 'maria.lopez@example.com';
const devon = 'devon.reed@example.com';

test('AC1 · a non-admin sees no entry and no queue', async ({ page }) => {
  const server = await install(page);
  await openAccount(page, 'b');
  await expect.poll(() => server.lists().length).toBe(1);
  await expect(entryLink(page)).toHaveCount(0);
  await caption(page, 'AC1 · Non-admin: no Admin entry on Account', 800);
  let release!: () => void;
  server.gate = new Promise<void>((resolve) => (release = resolve));
  await visitInApp(page, '/admin/access-requests');
  await expect(page.getByRole('heading', { level: 1, name: 'Checking your access' })).toBeVisible();
  await caption(page, 'AC1 · Direct visit: only an access check until the server answers', 900);
  release();
  await expect(page.getByRole('heading', { level: 1, name: "This page isn't available" })).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await caption(page, 'AC1 · Non-admin, direct visit: not available', 900);
});

test('AC2 · approve, and deny with a confirmation', async ({ page }) => {
  const server = await install(page);
  await openAccount(page, 'a');
  await expect(entryLink(page)).toBeVisible();
  await caption(page, 'AC2 · The admin opens the queue from Account', 500);
  await entryLink(page).click();
  await expect(rows(page)).toHaveCount(3);
  await button(page, `Approve, ${maria}`).click();
  await expect(page.getByTestId('admin-message')).toHaveText(`Access approved for ${maria}.`);
  await caption(page, 'AC2 · Approve works at once', 700);
  await button(page, `Deny, ${devon}`).click();
  await caption(page, 'AC2 · Deny asks first and names the account', 900);
  await button(page, 'Deny access').click();
  await expect(rowOf(page, 'uid-devon')).toContainText('Denied');
  await button(page, `Revoke, ${maria}`).click();
  await caption(page, 'AC2 · Revoke asks first too', 800);
  await button(page, 'Revoke access').click();
  await expect(rowOf(page, 'uid-maria')).toContainText('Denied');
  await caption(page, 'AC2 · Revoked; the row offers Approve again', 600);
  expect(server.decisions()).toHaveLength(3);
});

test('AC3 · conflict, uncertain outcome, empty filter', async ({ page }) => {
  const server = await install(page);
  await openQueue(page);
  server.rows[0].state = 'approved';
  server.rows[0].version = 2;
  await button(page, `Approve, ${maria}`).click();
  await expect(page.getByTestId('admin-message')).toHaveText('This request changed. Refresh to see its current status.');
  await caption(page, 'AC3 · Conflict: the request changed meanwhile', 900);
  server.nextDecision = () => ({ status: 503, body: {} });
  await button(page, `Approve, ${devon}`).click();
  await expect(page.getByTestId('admin-message')).toContainText("We couldn't confirm whether your decision");
  await caption(page, 'AC3 · Uncertain outcome: claims nothing, sends nothing again', 1100);
  expect(server.decisions()).toHaveLength(2); // the unclear one was not sent again
  await chooseFilter(page, 'All');
  await expect(page.getByTestId('admin-message')).toContainText("We couldn't confirm whether your decision");
  await caption(page, 'AC3 · The alert stays, so the status can be checked under All', 900);
  await button(page, `Approve, ${devon}`).click();
  await expect(page.getByTestId('admin-message')).toHaveText(`Access approved for ${devon}.`);
  await caption(page, 'AC3 · A definite answer clears the alert', 700);
  server.rows = server.rows.filter((row) => row.state !== 'pending' && row.state !== 'denied');
  await chooseFilter(page, 'Denied');
  await expect(page.getByTestId('admin-empty')).toHaveText('No requests match this filter.');
  await caption(page, 'AC3 · Empty filter', 600);
  await chooseFilter(page, 'Pending');
  await expect(page.getByTestId('admin-empty')).toHaveText('No access requests to review.');
  await caption(page, 'AC3 · Empty queue', 600);
});

test('AC4 · keyboard only, with focus returned and a working Back', async ({ page }) => {
  await install(page);
  await openQueue(page);
  await caption(page, 'AC4 · Keyboard only: Tab to Deny, then Enter', 400);
  for (let i = 0; i < 12 && (await focused(page)).name !== `Deny, ${maria}`; i += 1) await page.keyboard.press('Tab');
  await expect(button(page, `Deny, ${maria}`)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('group', { name: `Deny access for ${maria}?` })).toBeFocused();
  await caption(page, 'AC4 · Focus moves into the confirmation', 700);
  await page.keyboard.press('Escape');
  await expect(button(page, `Deny, ${maria}`)).toBeFocused();
  await caption(page, 'AC4 · Escape cancels; focus returns to Deny', 700);
  expect((await axeViolations(page)).filter((v) => !v.startsWith('region') && !v.includes('__pr_demo_caption__'))).toEqual([]);
  await button(page, 'Refresh').focus();
  await page.keyboard.press('Enter');
  await expect(rows(page)).toHaveCount(3);
  await expect(button(page, 'Refresh')).toBeFocused();
  await caption(page, 'AC4 · Enter on Refresh reloads and keeps focus there', 700);
  const back = page.getByRole('link', { name: 'Back', exact: true });
  await back.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();
  await caption(page, 'AC4 · Enter on Back returns to Account, still signed in', 700);
});

test('AC5 · mocked responses and synthetic people only', async ({ page }) => {
  const server = await install(page);
  await openQueue(page);
  await chooseFilter(page, 'All');
  const emails = await rows(page).getByText(/@/).allInnerTexts();
  expect(emails).toHaveLength(5);
  for (const email of emails) expect(email).toMatch(/@example\.com$/);
  expect(server.api.blocked).toEqual([]);
  await caption(page, 'AC5 · Every response is mocked; every name is synthetic', 900);
});
