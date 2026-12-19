import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { axeViolations } from './support/api';
import { entryLink, focused, install, openAccount, openQueue, SHOTS, visitInApp } from './support/admin';
import { beat, caption } from './support/pr-demo';

// #240 on the preview web export, in real Chromium. Also the PR demo: captions are no-ops unless
// PR_DEMO=1. Synthetic accounts and reports only. The 988 site is never contacted: the context answers
// for it with a placeholder page, and records the request so the address and referrer can be checked.
mkdirSync(SHOTS, { recursive: true });

const LINK = '988 Suicide & Crisis Lifeline';
const REPORT = 'Your feedback report';
const h1 = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const supportLink = (page: Page) => page.getByRole('link', { name: LINK });

type Visit = { url: string; referer: string | undefined };

async function placeholderFor988(context: BrowserContext) {
  const visits: Visit[] = [];
  await context.route(/^https:\/\/([^/]+\.)?988lifeline\.org(\/|$)/, async (route) => {
    const request = route.request();
    if (request.isNavigationRequest()) visits.push({ url: request.url(), referer: (await request.allHeaders()).referer });
    await route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><title>988 placeholder</title><body style="font:24px system-ui;padding:80px"><h1>Test placeholder for 988lifeline.org</h1><p>The real site is never contacted by this test.</p>',
    });
  });
  return visits;
}

async function openCrisisReport(page: Page, preview = 'scored-crisis-met') {
  const server = await install(page);
  await openAccount(page, 'a');
  await visitInApp(page, `/library/report?preview=${preview}`);
  await expect(supportLink(page)).toBeVisible();
  return server;
}

// Reaches a link with the Tab key alone, as a keyboard user would.
async function tabTo(page: Page, name: string) {
  for (let i = 0; i < 40 && (await focused(page)).name !== name; i += 1) await page.keyboard.press('Tab');
  expect((await focused(page)).name).toBe(name);
}

test('AC1 · Tab to the 988 link, press Enter, and it opens', async ({ page, context }) => {
  const visits = await placeholderFor988(context);
  await openCrisisReport(page);
  await caption(page, 'AC1 · Crisis report, keyboard only: Tab to the 988 link', 900);
  await tabTo(page, LINK);
  await supportLink(page).scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SHOTS, 'link-focused-1280.png') });
  await caption(page, 'AC1 · The 988 link has focus. Press Enter…', 1200);
  const opened = context.waitForEvent('page');
  await page.keyboard.press('Enter');
  const tab = await opened;
  await tab.waitForLoadState();
  expect(visits).toEqual([{ url: 'https://988lifeline.org/', referer: undefined }]);
  expect(await tab.evaluate(() => window.opener)).toBeNull();
  await page.bringToFront();
  await caption(page, `AC1 · Enter opened ${visits[0].url} in a new tab`, 1600);
});

test('AC2 · the report is still on screen and the student is still signed in', async ({ page, context }) => {
  await placeholderFor988(context);
  const server = await openCrisisReport(page);
  await tabTo(page, LINK);
  const address = page.url();
  const opened = context.waitForEvent('page');
  await page.keyboard.press('Enter');
  await (await opened).close();
  await page.bringToFront();
  expect(page.url()).toBe(address);
  await expect(h1(page, REPORT)).toBeVisible();
  await expect(supportLink(page)).toBeFocused();
  await caption(page, 'AC2 · Back from 988: the report is still here, focus still on the link', 1500);
  // Leave the way a student does: the report asks first (REP-2), then shows the scores screen.
  await page.getByRole('button', { name: 'Leave report', exact: true }).click();
  await page.getByRole('button', { name: 'Leave and view scores', exact: true }).click();
  await expect(page).toHaveURL(/\/history$/);
  await page.getByRole('tab', { name: 'Account', exact: true }).or(page.getByRole('link', { name: 'Account', exact: true })).first().click();
  await expect(h1(page, 'Account')).toBeVisible();
  expect(server.api.count('POST', '/v1/auth/google')).toBe(1);
  await caption(page, 'AC2 · Still signed in: Account opens without signing in again', 1300);
});

test('AC1 · a click opens it once, not twice', { tag: '@not-in-demo' }, async ({ page, context }) => {
  const visits = await placeholderFor988(context);
  await openCrisisReport(page);
  const opened = context.waitForEvent('page');
  await supportLink(page).click();
  await (await opened).waitForLoadState();
  // A second tab would already have been asked for by the same click; let the page settle and count.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect(context.pages()).toHaveLength(2);
  expect(visits).toHaveLength(1);
});

test('AC1 · the link works on a phone-sized window too, with no axe violation from it', { tag: '@not-in-demo' }, async ({ page, context }) => {
  const visits = await placeholderFor988(context);
  await page.setViewportSize({ width: 390, height: 844 });
  await openCrisisReport(page);
  await tabTo(page, LINK);
  await supportLink(page).scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SHOTS, 'link-focused-390.png') });
  const opened = context.waitForEvent('page');
  await page.keyboard.press('Enter');
  await (await opened).waitForLoadState();
  expect(visits).toHaveLength(1);
  const violations = await axeViolations(page);
  expect(violations.filter((v) => /link|988|color-contrast|target-size/.test(v))).toEqual([]);
});

// Everything on screen exposed as a link, and whether it has the address a browser needs for Enter.
const links = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[role="link"], a')]
      .filter((el) => el.offsetParent !== null)
      .map((el) => ({ name: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim(), address: el instanceof HTMLAnchorElement && el.hasAttribute('href') })),
  );

test('AC3 · every other link in the app answers Enter', async ({ page }) => {
  await install(page);
  await openQueue(page);
  const seen: Record<string, { name: string; address: boolean }[]> = {};
  seen.queue = await links(page);

  await page.getByRole('link', { name: 'Back', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(h1(page, 'Account')).toBeVisible();
  await caption(page, 'AC3 · Enter on Back, in the admin queue: works', 900);
  seen.account = await links(page);

  await entryLink(page).focus();
  await page.keyboard.press('Enter');
  await expect(h1(page, 'Access requests')).toBeVisible();
  await caption(page, 'AC3 · Enter on "Review access requests": works', 900);

  await visitInApp(page, '/library');
  await expect(h1(page, 'What would you like to practice?')).toBeVisible();
  seen.library = await links(page);
  await page.getByRole('button', { name: /^Prepare|^Start|^View|^Open/ }).first().click();
  const back = page.getByRole('link', { name: 'Back to library' });
  await expect(back).toBeVisible();
  seen.preparation = await links(page);
  await back.focus();
  await page.keyboard.press('Enter');
  await expect(h1(page, 'What would you like to practice?')).toBeVisible();
  await caption(page, 'AC3 · Enter on "Back to library": works', 900);

  for (const name of ['Score history', 'Account', 'Library']) {
    const item = page.getByRole('tab', { name, exact: true }).or(page.getByRole('link', { name, exact: true }));
    await item.first().focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp({ 'Score history': '/history', Account: '/account', Library: '/library' }[name] + '$'));
  }
  await caption(page, 'AC3 · Enter on each bottom tab: works', 900);
  await beat(page, 300);

  console.log(JSON.stringify(seen, null, 1));
  expect(Object.values(seen).flat().filter((link) => !link.address)).toEqual([]);
});
