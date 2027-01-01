import { expect, test, type Locator, type Page } from '@playwright/test';
import { join } from 'node:path';
import { axeViolations, expectFocusOnH1, openSignIn, signIn, type Reply } from './support/api';
import {
  button, chooseFilter, entryLink, focused, install, longPerson, openAccount, openQueue, overflow, PATHS, people, rowOf, rows,
  SHOTS, sizes, unbrokenPerson, visitInApp, type AdminServer, type Row, type Size,
} from './support/admin';

// #76 · the admin queue on the real web export, with every API and Google call mocked. Synthetic
// names and example.com emails only (AC5).

const CONFLICT = 'This request changed. Refresh to see its current status.';
const uncertain = (email: string) =>
  new RegExp(`^We couldn't confirm whether your decision for ${email.replaceAll('.', '\\.')} was saved\\.\\s*Look for this account under All and check its status before you decide again\\.$`);
const maria = 'maria.lopez@example.com';

// The page scrolls inside the app, so the window grows to the whole content for the picture.
async function shot(page: Page, name: string, size: Size | `w${number}`) {
  const before = page.viewportSize()!;
  const hidden = await page.evaluate(() =>
    Math.max(0, ...[...document.querySelectorAll('*')].filter((el) => /auto|scroll/.test(getComputedStyle(el).overflowY)).map((el) => el.scrollHeight - el.clientHeight)));
  await page.setViewportSize({ width: before.width, height: before.height + hidden });
  await page.screenshot({ path: join(SHOTS, `${name}-${size}.png`) });
  await page.setViewportSize(before);
}
// `region` (content outside a landmark) is a best-practice rule the app shell fails on every screen
// (#38 and #41 filter it the same way). Every WCAG A and AA rule must pass.
const axe = async (page: Page) => (await axeViolations(page)).filter((v) => !v.startsWith('region'));
const message = (page: Page) => page.getByTestId('admin-message');
const notAvailable = (page: Page) => page.getByRole('heading', { level: 1, name: "This page isn't available" });

// Records every document title and all page text the visitor could see from now on, even for a moment.
async function watchWords(page: Page) {
  await page.evaluate(() => {
    const seen = ((window as unknown as { __seen: string[] }).__seen = [] as string[]);
    const look = () => {
      for (const text of [`title: ${document.title}`, `page: ${document.body.innerText}`]) if (!seen.includes(text)) seen.push(text);
    };
    look();
    new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  return () => page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
}
// Anything recorded that names the queue, apart from the agreed not-available sentence.
const namesTheQueue = (seen: string[]) =>
  seen.filter((text) => /access requests/i.test(text.replace('Access requests can only be reviewed by the program administrator.', '')));

for (const size of Object.keys(sizes) as Size[]) {
  test.describe(`${size} px`, () => {
    test.use({ viewport: sizes[size] });

    test('AC1 · a non-admin sees no entry, and a direct visit shows the not-available state', async ({ page }) => {
      const server = await install(page);
      await openAccount(page, 'b');
      await expect.poll(() => server.lists().length).toBe(1);
      await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
      await expect(page.getByTestId('admin-entry')).toHaveCount(0);
      await shot(page, 'account-non-admin', size);
      await visitInApp(page, '/admin/access-requests');
      await expect(notAvailable(page)).toBeVisible();
      await expect(page.getByText('Access requests can only be reviewed by the program administrator.')).toBeVisible();
      await expect(rows(page)).toHaveCount(0);
      await expect(page.getByRole('group', { name: 'Show requests' })).toHaveCount(0);
      expect(await page.locator('body').innerText()).not.toContain('@');
      expect(new URL(page.url()).pathname).toBe('/admin/access-requests');
      await shot(page, 'not-available-non-admin', size);
      expect(await axe(page)).toEqual([]);
    });

    for (const [who, account] of [['a non-admin', 'b'], ['the admin', 'a']] as const) {
      test(`AC1 · before the first answer, ${who} sees only the access check`, async ({ page }) => {
        const server = await install(page);
        // Account's own admin check fails, so the app does not know yet who this is.
        server.nextList = () => ({ status: 503, body: {} });
        await openAccount(page, account);
        await expect.poll(() => server.lists().length).toBe(1);
        const seen = await watchWords(page);
        let release!: () => void;
        server.gate = new Promise<void>((resolve) => (release = resolve));
        await visitInApp(page, '/admin/access-requests');
        await expect.poll(() => server.lists().length).toBe(2);
        await expect(page.getByRole('heading', { level: 1, name: 'Checking your access' })).toBeVisible();
        await expectFocusOnH1(page, 'Checking your access');
        await expect(page).toHaveTitle('Checking your access · CaseStudy Tech');
        await expect(page.getByRole('group', { name: 'Show requests' })).toHaveCount(0);
        await expect(button(page, 'Refresh')).toHaveCount(0);
        if (account === 'b') await shot(page, 'first-load-non-admin', size);
        expect(await axe(page)).toEqual([]);
        release();
        if (account === 'a') return expect(rows(page)).toHaveCount(3);
        await expect(notAvailable(page)).toBeVisible();
        await expectFocusOnH1(page, "This page isn't available");
        expect(namesTheQueue(await seen())).toEqual([]);
      });
    }

    test('AC1 · a failed first call names no admin page, and Try again ends at not available', async ({ page }) => {
      const server = await install(page);
      const failed = () => ({ status: 503, body: {} });
      server.nextList = failed;
      await openAccount(page, 'b');
      await expect.poll(() => server.lists().length).toBe(1);
      const seen = await watchWords(page);
      server.nextList = failed;
      await visitInApp(page, '/admin/access-requests');
      await expect(button(page, 'Try again')).toBeVisible();
      await expect(page.getByRole('heading', { level: 1, name: "We couldn't check your access" })).toBeVisible();
      await expect(page).toHaveTitle("We couldn't check your access · CaseStudy Tech");
      await expect(page.getByRole('group', { name: 'Show requests' })).toHaveCount(0);
      await expect(button(page, 'Refresh')).toHaveCount(0);
      await shot(page, 'first-load-failed', size);
      expect(await axe(page)).toEqual([]);
      server.nextList = failed;
      await button(page, 'Try again').click();
      await expect.poll(() => server.lists().length).toBe(3);
      await expect(button(page, 'Try again')).toBeFocused();
      await button(page, 'Try again').click();
      await expect(notAvailable(page)).toBeVisible();
      await expectFocusOnH1(page, "This page isn't available");
      expect(namesTheQueue(await seen())).toEqual([]);
    });

    test('AC1 · a signed-out direct visit goes to Sign in and asks the admin API nothing', async ({ page }) => {
      const server = await install(page);
      await openSignIn(page, '/admin/access-requests');
      expect(new URL(page.url()).pathname).toBe('/sign-in');
      expect(server.api.calls).toEqual([]);
    });

    test('AC1 · the admin sees the entry on Account, and it opens the queue', async ({ page }) => {
      await install(page);
      await openAccount(page, 'a');
      await expect(entryLink(page)).toBeVisible();
      await shot(page, 'account-admin', size);
      expect(await axe(page)).toEqual([]);
      await entryLink(page).click();
      await expect(page).toHaveURL(/\/admin\/access-requests$/);
      await expect(rows(page)).toHaveCount(3);
      await expect(page).toHaveTitle('Access requests · CaseStudy Tech');
      await page.getByRole('link', { name: 'Back', exact: true }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();
    });

    test('AC4 · focus lands on the h1 on arrival, and no load takes it from where the reader went', async ({ page }) => {
      const server = await install(page);
      let release!: () => void;
      const hold = () => (server.gate = new Promise<void>((resolve) => (release = resolve)));
      await openAccount(page, 'a');
      await expect(entryLink(page)).toBeVisible();
      hold();
      await entryLink(page).click();
      await expectFocusOnH1(page, 'Access requests');
      // The reader moves on before the first list arrives.
      const back = page.getByRole('link', { name: 'Back', exact: true });
      await back.focus();
      release();
      await expect(rows(page)).toHaveCount(3);
      await expect(back).toBeFocused();
      // Refresh, then a filter: each keeps focus through its own load.
      hold();
      await button(page, 'Refresh').click();
      await page.getByTestId('admin-filter-denied').focus();
      release();
      await expect(rows(page)).toHaveCount(3);
      await expect(page.getByTestId('admin-filter-denied')).toBeFocused();
      // The reload after an uncertain outcome leaves focus on the alert, or where the reader went.
      server.nextDecision = () => ({ status: 503, body: {} });
      await button(page, `Approve, ${maria}`).click();
      await expect(message(page)).toBeFocused();
      await expect(rows(page)).toHaveCount(3);
      await expect(message(page)).toBeFocused();
      // Coming back to the tab re-checks access; focus stays.
      await button(page, 'Refresh').focus();
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await page.waitForLoadState('networkidle');
      await expect(button(page, 'Refresh')).toBeFocused();
    });

    test('AC3 · the uncertain alert stays until that account gets a definite answer', async ({ page }) => {
      const server = await install(page);
      await openQueue(page);
      // The server saved it, but the answer was lost.
      server.nextDecision = (apply) => ({ ...apply(), abort: true });
      await button(page, `Approve, ${maria}`).click();
      await expect(message(page)).toHaveText(uncertain(maria));
      await expect(rows(page)).toHaveCount(2);
      await button(page, 'Refresh').click();
      await expect(rows(page)).toHaveCount(2);
      await expect(message(page)).toHaveText(uncertain(maria));
      await chooseFilter(page, 'All');
      await expect(rowOf(page, 'uid-maria')).toContainText('Approved');
      await expect(message(page)).toHaveText(uncertain(maria));
      await shot(page, 'uncertain-kept-under-all', size);
      expect(await axe(page)).toEqual([]);
      // A definite answer for someone else shows beside it, and goes with the next filter.
      await button(page, 'Approve, devon.reed@example.com').click();
      await expect(message(page)).toHaveText([uncertain(maria), 'Access approved for devon.reed@example.com.']);
      await shot(page, 'uncertain-beside-success', size);
      expect(await axe(page)).toEqual([]);
      await chooseFilter(page, 'Approved');
      await expect(message(page)).toHaveText([uncertain(maria)]);
      // A second unclear answer for the same account leaves one alert, and a definite one clears it.
      server.nextDecision = () => ({ status: 503, body: {} });
      await button(page, `Revoke, ${maria}`).click();
      await button(page, 'Revoke access').click();
      await expect(message(page)).toHaveText([uncertain(maria)]);
      await button(page, `Revoke, ${maria}`).click();
      await button(page, 'Revoke access').click();
      await expect(message(page)).toHaveText([`Access revoked for ${maria}.`]);
      expect(server.decisions()).toHaveLength(4);
    });

    test('R4 · a rejected decision names the account and says nothing changed', async ({ page }) => {
      const server = await install(page);
      await openQueue(page);
      server.nextDecision = () => ({ status: 400, body: { detail: 'invalid_request' } });
      await button(page, `Approve, ${maria}`).click();
      await expect(message(page)).toHaveText(`We couldn't save that decision for ${maria}. Nothing was changed. Refresh, then try again.`);
      await expect(rowOf(page, 'uid-maria')).toContainText('Pending');
      await shot(page, 'rejected', size);
      expect(await axe(page)).toEqual([]);
    });

    for (const access of ['missing', 'pending', 'denied']) {
      test(`AC1 · an admin whose own access is ${access} reaches the queue from the access screen; a non-admin does not`, async ({ page }) => {
        await install(page, { access });
        await openSignIn(page);
        await signIn(page, 'a');
        await expect(entryLink(page)).toBeVisible();
        if (access === 'missing') {
          await shot(page, 'access-screen-admin', size);
          expect(await axe(page)).toEqual([]);
        }
        await entryLink(page).click();
        await expect(rows(page)).toHaveCount(3);
        await page.getByRole('link', { name: 'Back', exact: true }).click();
        await page.getByRole('button', { name: 'Sign out' }).click();
        await signIn(page, 'b');
        await expect(page.getByRole('heading', { level: 2, name: 'Your account' })).toBeVisible();
        await page.waitForLoadState('networkidle');
        await expect(page.getByTestId('admin-entry')).toHaveCount(0);
        if (access === 'missing') await shot(page, 'access-screen-non-admin', size);
      });
    }

    test('AC2 · Approve sends once with the version; Deny, Revoke and Approve again follow', async ({ page }) => {
      const server = await install(page);
      await openQueue(page);
      await shot(page, 'pending-list', size);
      expect(await axe(page)).toEqual([]);
      const row = rowOf(page, 'uid-maria');
      await button(page, `Approve, ${maria}`).click();
      await expect(message(page)).toHaveText(`Access approved for ${maria}.`);
      await expect(row).toContainText('Approved');
      expect((await focused(page)).name).toBe('Approved');
      // Revoke: names the account, and nothing is sent until it is confirmed.
      await button(page, `Revoke, ${maria}`).click();
      const group = page.getByRole('group', { name: `Revoke access for ${maria}?` });
      await expect(group).toBeFocused();
      await expect(group.getByText('Name', { exact: true })).toBeVisible();
      await expect(group.getByText('Maria Lopez', { exact: true })).toBeVisible();
      await expect(group).toHaveAccessibleDescription('This account loses access right away, even during a practice session. Its saved scores are kept. You can approve it again later.');
      expect(server.decisions()).toHaveLength(1);
      await shot(page, 'revoke-confirmation', size);
      expect(await axe(page)).toEqual([]);
      await group.getByRole('button', { name: 'Revoke access' }).click();
      await expect(message(page)).toHaveText(`Access revoked for ${maria}.`);
      await expect(row).toContainText('Denied');
      await button(page, `Approve again, ${maria}`).click();
      await expect(message(page)).toHaveText(`Access approved again for ${maria}.`);
      await shot(page, 'approved-again', size);
      // Deny on another row.
      await button(page, 'Deny, devon.reed@example.com').click();
      const deny = page.getByRole('group', { name: 'Deny access for devon.reed@example.com?' });
      await expect(deny).toBeFocused();
      await expect(deny.getByText('Devon Reed', { exact: true })).toBeVisible();
      await expect(deny).toHaveAccessibleDescription("This account won't be able to practice or ask for access again. You can still approve it later.");
      await shot(page, 'deny-confirmation', size);
      expect(await axe(page)).toEqual([]);
      await deny.getByRole('button', { name: 'Deny access' }).click();
      await expect(message(page)).toHaveText('Request denied for devon.reed@example.com.');
      expect(server.decisions().map((c) => JSON.parse(c.body!))).toEqual([
        { uid: 'uid-maria', action: 'approve', version: 1 },
        { uid: 'uid-maria', action: 'revoke', version: 2 },
        { uid: 'uid-maria', action: 'approve', version: 3 },
        { uid: 'uid-devon', action: 'deny', version: 1 },
      ]);
    });

    test('AC2 · only the acting row waits, and a second press sends nothing', async ({ page }) => {
      const server = await install(page);
      await openQueue(page);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      server.nextDecision = async (apply) => (await gate, apply());
      await button(page, `Approve, ${maria}`).dblclick();
      const acting = rowOf(page, 'uid-maria').getByRole('button');
      await expect(acting.first()).toHaveAccessibleName(`Approving…, ${maria}`);
      await expect(acting.first()).toHaveAttribute('aria-busy', 'true');
      for (const each of await acting.all()) await expect(each).toBeDisabled();
      for (const each of await rowOf(page, 'uid-devon').getByRole('button').all()) await expect(each).toBeEnabled();
      await expect(button(page, 'Refresh')).toBeEnabled();
      await shot(page, 'row-busy', size);
      release();
      await expect(message(page)).toHaveText(`Access approved for ${maria}.`);
      expect(server.decisions()).toHaveLength(1);
    });

    test('AC3 · a conflict shows the fixed words and the reloaded status', async ({ page }) => {
      const server = await install(page);
      await openQueue(page);
      await chooseFilter(page, 'All');
      // Someone else decided first, so this screen's version is old.
      server.rows[0].state = 'approved';
      server.rows[0].version = 2;
      const loads = server.lists().length;
      await button(page, `Approve, ${maria}`).click();
      await expect(message(page)).toHaveText(CONFLICT);
      await expect(message(page).getByRole('alert')).toHaveCount(1);
      await expect(message(page)).toBeFocused();
      await expect(rowOf(page, 'uid-maria')).toContainText('Approved');
      expect(server.lists()).toHaveLength(loads + 1);
      expect(server.decisions()).toHaveLength(1);
      await shot(page, 'conflict', size);
      expect(await axe(page)).toEqual([]);
    });

    const unclear: [string, (apply: () => Reply) => Reply][] = [
      ['a lost connection after the server saved it', (apply) => ({ ...apply(), abort: true })],
      ['a lost connection before the server saved it', () => ({ status: 0, abort: true })],
      ['a 503', () => ({ status: 503, body: { detail: 'unavailable' } })],
      ['a 200 the app cannot read', () => ({ status: 200, body: { ok: true } })],
    ];
    for (const [name, reply] of unclear) {
      test(`AC3 · uncertain: ${name} claims neither outcome and never resends`, async ({ page }) => {
        const server = await install(page);
        await openQueue(page);
        const loads = server.lists().length;
        server.nextDecision = reply;
        await button(page, `Approve, ${maria}`).click();
        await expect(message(page)).toHaveText(uncertain(maria));
        await expect(message(page)).toBeFocused();
        await expect(page.getByText('Loading access requests…')).toHaveCount(0);
        await expect(page.getByText(/Access approved|Nothing was changed/)).toHaveCount(0);
        await page.waitForLoadState('networkidle');
        expect(server.decisions()).toHaveLength(1);
        expect(server.lists()).toHaveLength(loads + 1);
        if (name === 'a 503') {
          await shot(page, 'uncertain', size);
          expect(await axe(page)).toEqual([]);
        }
      });
    }

    test('AC3 · empty queue and empty filter', async ({ page }) => {
      const server = await install(page, { rows: people().filter((r) => r.state === 'approved') });
      await openQueue(page);
      await expect(page.getByTestId('admin-empty')).toHaveText('No access requests to review.');
      await shot(page, 'empty-queue', size);
      expect(await axe(page)).toEqual([]);
      await chooseFilter(page, 'Denied');
      await expect(page.getByTestId('admin-empty')).toHaveText('No requests match this filter.');
      await shot(page, 'empty-filter', size);
      expect(await axe(page)).toEqual([]);
      expect(server.lists().slice(-2).map((c) => c.search)).toEqual(['?state=pending&limit=25', '?state=denied&limit=25']);
    });

    test('R4 · the alert and the load error both stay when the reload fails, and Try again recovers', async ({ page }) => {
      const server = await install(page);
      await openQueue(page);
      server.nextDecision = () => {
        server.nextList = () => ({ status: 503, body: {} });
        return { status: 503, body: {} };
      };
      await button(page, `Approve, ${maria}`).click();
      await expect(page.getByText("We couldn't load access requests.")).toBeVisible();
      await expect(message(page)).toHaveText(uncertain(maria));
      await expect(rows(page)).toHaveCount(0);
      await shot(page, 'uncertain-and-load-failed', size);
      expect(await axe(page)).toEqual([]);
      await button(page, 'Try again').click();
      await expect(rows(page)).toHaveCount(3);
    });

    test('R7 · a 403 mid-session closes the queue, the confirmation and the entry', async ({ page }) => {
      const server = await install(page);
      await openQueue(page);
      await button(page, `Deny, ${maria}`).click();
      server.admins.clear();
      await button(page, 'Deny access').click();
      await expect(notAvailable(page)).toBeVisible();
      await expect(page.getByText('Your account can no longer review access requests, so the list was closed.')).toBeVisible();
      await expectFocusOnH1(page, "This page isn't available");
      await expect(rows(page)).toHaveCount(0);
      await expect(page.getByTestId('admin-confirmation')).toHaveCount(0);
      expect(await page.locator('body').innerText()).not.toContain('@');
      await shot(page, 'admin-lost', size);
      await page.getByRole('link', { name: 'Back', exact: true }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();
      await expect(entryLink(page)).toHaveCount(0);
    });

    test('R8 · long names and emails wrap, with nothing cut off', async ({ page }) => {
      await install(page, { rows: [longPerson(), ...people()] });
      await openQueue(page);
      await shot(page, 'long-name-email', size);
      await button(page, `Deny, ${longPerson().email}`).click();
      await shot(page, 'long-name-email-confirmation', size);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      expect(await clipped(page)).toEqual([]);
    });

    test('R8 · a long name with no spaces wraps inside its row', async ({ page }) => {
      await install(page, { rows: [unbrokenPerson(), ...people()] });
      await openQueue(page);
      await shot(page, 'unbroken-name', size);
      await button(page, `Deny, ${unbrokenPerson().email}`).click();
      await shot(page, 'unbroken-name-confirmation', size);
      expect(await clipped(page)).toEqual([]);
    });
  });
}

// Text boxes inside the list that stick out of their row or the window, so part of them can't be read.
const clipped = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    for (const row of document.querySelectorAll('[data-testid^="admin-request-"]')) {
      const box = row.getBoundingClientRect();
      for (const el of row.querySelectorAll('*')) {
        const r = el.getBoundingClientRect();
        if (r.right > box.right + 1 || r.left < box.left - 1 || el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0)
          out.push(`${(el.textContent ?? '').slice(0, 40)} [${Math.round(r.left)}-${Math.round(r.right)} in ${Math.round(box.left)}-${Math.round(box.right)}]`);
      }
      const cells = [...row.querySelectorAll('[role="cell"]')].map((cell) => cell.getBoundingClientRect());
      cells.forEach((cell, i) => {
        if (i > 0 && cell.left < cells[i - 1].right - 1) out.push(`cell ${i} overlaps`);
      });
    }
    return out;
  });

// Where the browser broke a line inside an ordinary email, as "maria.lopez@exa|mple.com".
const brokenEmails = (page: Page, emails: string[]) =>
  page.evaluate((wanted) => {
    const out: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const email of wanted) {
        const start = (node.textContent ?? '').indexOf(email);
        if (start < 0 || !node.parentElement?.getClientRects().length) continue;
        const top = (i: number) => {
          const range = document.createRange();
          range.setStart(node, start + i);
          range.setEnd(node, start + i + 1);
          return range.getBoundingClientRect().top;
        };
        for (let i = 1; i < email.length; i += 1)
          if (top(i) > top(i - 1) + 2) out.push(`${node.parentElement.closest('[role="group"]') ? 'confirmation' : 'list'}: ${email.slice(0, i)}|${email.slice(i)}`);
      }
    }
    return out;
  }, emails);

// The list becomes a table here (ui.md §2).
const TABLE_FROM = 1040;
for (const width of [320, 700, 768, 960, 1039, 1040]) {
  test(`R8 · at ${width} px: ${width < TABLE_FROM ? 'cards' : 'the table'}, nothing overflows, with a confirmation open`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await install(page, { rows: [longPerson(), ...people()] });
    await openQueue(page);
    await expect(page.getByRole('table')).toHaveCount(width < TABLE_FROM ? 0 : 1);
    await expect(page.getByRole('list', { name: 'Access requests' })).toHaveCount(width < TABLE_FROM ? 1 : 0);
    const ordinary = people().map((person) => person.email);
    expect(await brokenEmails(page, ordinary)).toEqual([]);
    await button(page, `Deny, ${maria}`).click();
    if (width !== 960) await shot(page, 'confirmation-open', `w${width}`);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    expect(await clipped(page)).toEqual([]);
    expect(await axe(page)).toEqual([]);
    if (width >= 700) expect(await brokenEmails(page, ordinary)).toEqual([]);
  });
}

// Presses Tab and returns what each stop is, checking that each one shows a visible focus ring.
async function tabTo(page: Page, name: string, limit = 40) {
  const stops: string[] = [];
  for (let i = 0; i < limit; i += 1) {
    await page.keyboard.press('Tab');
    const now = await focused(page);
    stops.push(now.name);
    const stop = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return {
        ring: !/rgba\(0, 0, 0, 0\)/.test(style.borderTopColor) || style.outlineStyle !== 'none' || style.boxShadow !== 'none',
        height: box.height,
        obscured: !(top && (el.contains(top) || top.contains(el))),
      };
    });
    expect(stop.ring, `focus ring on "${now.name}"`).toBe(true); // WCAG 2.4.7
    expect(stop.obscured, `"${now.name}" hidden while focused`).toBe(false); // WCAG 2.2, 2.4.11
    expect(stop.height, `height of "${now.name}"`).toBeGreaterThanOrEqual(44); // above WCAG 2.2, 2.5.8
    if (now.name === name) return stops;
  }
  throw new Error(`Tab never reached "${name}": ${stops.join(' > ')}`);
}

for (const size of Object.keys(sizes) as Size[]) {
  test(`AC4 · keyboard only at ${size} px: every control is reached and works`, async ({ page }) => {
    await page.setViewportSize(sizes[size]);
    const many: Row[] = Array.from({ length: 27 }, (_, i) => ({
      ...people()[0], uid: `uid-${i}`, display_name: `Student ${i}`, email: `student${i}@example.com`,
    }));
    const server = await install(page, { rows: [...many, ...people().filter((r) => r.state !== 'pending')] });
    await openAccount(page, 'a');
    await expect(entryLink(page)).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await tabTo(page, 'Review access requests');
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveCount(25);
    await expectFocusOnH1(page, 'Access requests');

    // Reading order, from the heading down, then the rows.
    const stops = await tabTo(page, 'Deny, student0@example.com');
    expect(stops).toEqual(['Pending', 'Approved', 'Denied', 'All', 'Refresh', 'Approve, student0@example.com', 'Deny, student0@example.com']);

    // Deny opens by keyboard, takes focus, and Cancel and Escape both give it back.
    await page.keyboard.press('Enter');
    const group = page.getByRole('group', { name: 'Deny access for student0@example.com?' });
    await expect(group).toBeFocused();
    expect(await tabTo(page, 'Cancel')).toEqual(['Deny access', 'Cancel']);
    await page.keyboard.press('Space');
    await expect(button(page, 'Deny, student0@example.com')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(group).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(button(page, 'Deny, student0@example.com')).toBeFocused();
    expect(server.decisions()).toHaveLength(0);
    await page.keyboard.press('Enter');
    await tabTo(page, 'Deny access');
    await page.keyboard.press('Enter');
    await expect(rowOf(page, 'uid-0').getByText('Denied', { exact: true })).toBeFocused();
    await tabTo(page, 'Approve again, student0@example.com');
    await page.keyboard.press('Enter');
    await expect(rowOf(page, 'uid-0').getByText('Approved', { exact: true })).toBeFocused();

    // Load more: focus lands on the first new row.
    await tabTo(page, 'Load more requests', 60);
    await page.keyboard.press('Enter');
    await expect(rows(page)).toHaveCount(27);
    await expect(rowOf(page, 'uid-25').getByText('student25@example.com', { exact: true })).toBeFocused();

    // Filters and Refresh by keyboard; the filter keeps focus.
    const back = page.getByRole('link', { name: 'Back', exact: true });
    await back.focus();
    await tabTo(page, 'Approved');
    await page.keyboard.press('Space');
    await expect(rows(page)).toHaveCount(2);
    await expect(page.getByTestId('admin-filter-approved')).toBeFocused();
    await expect(page.getByTestId('admin-filter-approved')).toHaveAttribute('aria-pressed', 'true');
    await tabTo(page, 'Revoke, sam.kim@example.com');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('group', { name: 'Revoke access for sam.kim@example.com?' })).toBeFocused();
    await tabTo(page, 'Cancel');
    await page.keyboard.press('Enter');
    await expect(button(page, 'Revoke, sam.kim@example.com')).toBeFocused();
    const loads = server.lists().length;
    await back.focus();
    await tabTo(page, 'Refresh');
    await page.keyboard.press('Enter');
    await expect.poll(() => server.lists().length).toBe(loads + 1);
    await expect(rows(page)).toHaveCount(2);
  });
}

for (const [who, account, access] of [
  ['the admin', 'a', 'approved'],
  ['a non-admin', 'b', 'approved'],
  ['an admin without approval', 'a', 'missing'],
] as const) {
  for (const way of ['Enter', 'a click'] as const) {
    test(`AC4 · Back works with ${way} for ${who}, with no reload and the sign-in kept`, async ({ page }) => {
      const server = await install(page, { access });
      const home = access === 'approved' ? 'Account' : 'Request access';
      if (access === 'approved') await openAccount(page, account);
      else {
        await openSignIn(page);
        await signIn(page, account);
      }
      await expect(page.getByRole('heading', { level: 1, name: home })).toBeVisible();
      if (account === 'a') await entryLink(page).click();
      else await visitInApp(page, '/admin/access-requests');
      const here = account === 'a' ? 'Access requests' : "This page isn't available";
      await expect(page.getByRole('heading', { level: 1, name: here })).toBeVisible();
      await page.evaluate(() => ((window as unknown as { __sameDocument: boolean }).__sameDocument = true));
      const documents: string[] = [];
      page.on('request', (request) => request.isNavigationRequest() && documents.push(request.url()));
      const back = page.getByRole('link', { name: 'Back', exact: true });
      if (way === 'Enter') {
        await back.focus();
        await page.keyboard.press('Enter');
      } else await back.click();
      await expect(page.getByRole('heading', { level: 1, name: here })).toHaveCount(0);
      // Still signed in: a signed-in home, not Sign in.
      // The Library can stay in view for a moment while the Account tab takes its place.
      await expect(page.getByRole('heading', { level: 1, name: new RegExp(`^(${home}|What would you like to practice\\?)$`) }).first()).toBeVisible();
      await expect(page.getByRole('heading', { level: 1, name: 'Sign in to CaseStudy Tech' })).toHaveCount(0);
      await page.waitForLoadState('networkidle');
      expect(documents).toEqual([]);
      expect(await page.evaluate(() => (window as unknown as { __sameDocument?: boolean }).__sameDocument)).toBe(true);
      expect(server.api.count('POST', '/v1/auth/google')).toBe(1);
    });
  }
}

// Every visible button or link drawn with the focus ring, and whether it really has focus.
const rings = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll('[role="button"], [role="link"], button, a')]
    .filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).outlineStyle !== 'none')
    .map((el) => `${el.getAttribute('aria-label') ?? el.textContent}${el === document.activeElement ? '' : ' (not focused)'}`));

// What each action does with focus once its answer arrives (ui.md §5).
const manyRows = (): Row[] => Array.from({ length: 27 }, (_, i) => ({
  ...people()[0], uid: `uid-${i}`, display_name: `Student ${i}`, email: `student${i}@example.com`,
}));
const unavailable = (): Reply => ({ status: 503, body: {} });
const failList = (server: AdminServer) => (server.nextList = unavailable);
const approve = `Approve, ${maria}`;
type FocusCase = {
  name: string;
  press: string;
  rows?: () => Row[];
  prepare?: (page: Page) => Promise<unknown>;
  answer?: (server: AdminServer) => unknown;
  done: (page: Page) => Promise<unknown>;
  lands: (page: Page) => Locator;
  // The button that shows the ring afterwards; none when focus lands on text.
  ring?: string;
};
const loadFailed = (page: Page) => expect(page.getByText("We couldn't load access requests.")).toBeVisible();
const openFailed = async (page: Page) => {
  await button(page, 'Refresh').click();
  await loadFailed(page);
};
const focusCases: FocusCase[] = [
  { name: 'Refresh, loaded', press: 'Refresh', done: (page) => expect(rows(page)).toHaveCount(3), lands: (page) => button(page, 'Refresh'), ring: 'Refresh' },
  { name: 'Refresh, failed', press: 'Refresh', answer: failList, done: loadFailed, lands: (page) => button(page, 'Refresh'), ring: 'Refresh' },
  { name: 'Try again, loaded', press: 'Try again', prepare: openFailed, done: (page) => expect(rows(page)).toHaveCount(3), lands: (page) => page.getByRole('heading', { level: 1 }) },
  { name: 'Try again, failed', press: 'Try again', prepare: openFailed, answer: failList, done: (page) => expect(button(page, 'Try again')).toBeEnabled(), lands: (page) => button(page, 'Try again'), ring: 'Try again' },
  { name: 'Load more, loaded', press: 'Load more requests', rows: manyRows, done: (page) => expect(rows(page)).toHaveCount(27), lands: (page) => rowOf(page, 'uid-25').getByText('student25@example.com', { exact: true }) },
  { name: 'Load more, failed', press: 'Load more requests', rows: manyRows, answer: failList, done: (page) => expect(page.getByText("We couldn't load more requests. Try again.").first()).toBeVisible(), lands: (page) => button(page, 'Load more requests'), ring: 'Load more requests' },
  { name: 'Approve, saved', press: approve, done: (page) => expect(message(page)).toHaveText(`Access approved for ${maria}.`), lands: (page) => rowOf(page, 'uid-maria').getByText('Approved', { exact: true }) },
  { name: 'Approve, rejected', press: approve, answer: (server) => (server.nextDecision = () => ({ status: 400, body: {} })), done: (page) => expect(message(page)).toContainText('Nothing was changed.'), lands: message },
  { name: 'Approve, uncertain', press: approve, answer: (server) => (server.nextDecision = unavailable), done: (page) => expect(message(page)).toHaveText(uncertain(maria)), lands: message },
  { name: 'Approve, conflict', press: approve, answer: (server) => (server.nextDecision = () => ({ status: 409, body: { detail: 'version_conflict' } })), done: (page) => expect(message(page)).toHaveText(CONFLICT), lands: message },
  { name: 'Deny, confirmed', press: 'Deny access', prepare: (page) => button(page, `Deny, ${maria}`).click(), done: (page) => expect(message(page)).toHaveText(`Request denied for ${maria}.`), lands: (page) => rowOf(page, 'uid-maria').getByText('Denied', { exact: true }) },
];
for (const size of Object.keys(sizes) as Size[])
  for (const each of focusCases)
    for (const reader of ['stays', 'moves on'] as const)
      test(`AC4 · focus at ${size} px · ${each.name}: the reader ${reader}`, async ({ page }) => {
        await page.setViewportSize(sizes[size]);
        const server = await install(page, { rows: each.rows?.() });
        await openQueue(page);
        if (each.prepare) {
          if (each.press === 'Try again') failList(server);
          await each.prepare(page);
        }
        let release!: () => void;
        server.gate = new Promise<void>((resolve) => (release = resolve));
        each.answer?.(server);
        const calls = server.api.calls.length;
        await button(page, each.press).focus();
        await expect.poll(() => rings(page)).toEqual([each.press]);
        await page.keyboard.press('Enter');
        await expect.poll(() => server.api.calls.length).toBeGreaterThan(calls);
        // Busy: the pressed button is unavailable, so nothing is drawn as focused.
        await expect.poll(() => rings(page)).toEqual([]);
        const elsewhere = page.getByTestId('admin-filter-approved');
        if (reader === 'moves on') await elsewhere.focus();
        server.gate = undefined;
        release();
        await each.done(page);
        await expect(reader === 'stays' ? each.lands(page) : elsewhere).toBeFocused();
        // Any reload that follows must not move it either.
        await page.waitForLoadState('networkidle');
        await expect(page.getByText('Loading access requests…')).toHaveCount(0);
        await expect(reader === 'stays' ? each.lands(page) : elsewhere).toBeFocused();
        await expect.poll(() => rings(page)).toEqual(reader === 'moves on' ? ['Approved'] : each.ring ? [each.ring] : []);
      });

test('AC4 · a ring never stays behind after the mouse is used', async ({ page }) => {
  await install(page);
  await openQueue(page);
  await button(page, 'Refresh').click();
  await expect(rows(page)).toHaveCount(3);
  await chooseFilter(page, 'All');
  await expect.poll(() => rings(page)).toEqual(['All']);
});

// The shared Button (#58) changed for D6, so other screens that use it are checked too.
for (const [name, access, label, busyLabel, hold] of [
  ['Check again', 'pending', 'Check again', 'Checking…', '/v1/access'],
  ['Request access, failed', 'missing', 'Request access', 'Sending request…', '/v1/access/request'],
] as const)
  test(`shared Button · access screen · ${name}: the ring leaves while busy and comes back`, async ({ page }) => {
    const server = await install(page, { access });
    await openSignIn(page);
    await signIn(page, 'b');
    await expect(button(page, label)).toBeVisible();
    await page.waitForLoadState('networkidle');
    let release!: (reply: Reply) => void;
    const held = new Promise<Reply>((resolve) => (release = resolve));
    if (hold === '/v1/access') server.api.access.b = () => held;
    else server.api.request.b = () => held;
    await tabTo(page, label);
    await expect.poll(() => rings(page)).toEqual([label]);
    await page.screenshot({ path: join(SHOTS, `shared-button-${access}-focused.png`) });
    await page.keyboard.press('Enter');
    await expect(button(page, busyLabel)).toBeVisible();
    await expect.poll(() => rings(page)).toEqual([]);
    release(hold === '/v1/access' ? { status: 200, body: { state: 'pending' } } : unavailable());
    await expect(button(page, label)).toBeFocused();
    await expect.poll(() => rings(page)).toEqual([label]);
    await page.screenshot({ path: join(SHOTS, `shared-button-${access}-after.png`) });
    await page.keyboard.press('Tab');
    await expect.poll(() => rings(page)).toEqual([(await focused(page)).name]);
    expect((await focused(page)).name).not.toBe(label);
  });

test('shared Button · Account · the ring follows focus through the delete dialog', async ({ page }) => {
  await install(page);
  await openAccount(page, 'b');
  await page.waitForLoadState('networkidle');
  await tabTo(page, 'Sign out');
  await expect.poll(() => rings(page)).toEqual(['Sign out']);
  await tabTo(page, 'Delete account');
  await expect.poll(() => rings(page)).toEqual(['Delete account']);
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog').or(page.getByRole('alertdialog'));
  await expect(dialog).toBeVisible();
  await expect.poll(async () => (await rings(page)).filter((name) => name.endsWith('(not focused)'))).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(button(page, 'Delete account')).toBeFocused();
  await expect.poll(() => rings(page)).toEqual(['Delete account']);
});

test('R4 · a timeout is uncertain, and one request was sent', async ({ page }) => {
  const server = await install(page);
  await openQueue(page);
  server.nextDecision = () => new Promise<Reply>(() => undefined);
  await button(page, `Approve, ${maria}`).click();
  await expect(message(page)).toHaveText(uncertain(maria), { timeout: 20_000 });
  expect(server.decisions()).toHaveLength(1);
});

test('AC5 · R9 · names and emails stay out of addresses, storage and the console, and only the mocks are called', async ({ page }) => {
  const logged: string[] = [];
  const urls: string[] = [];
  page.on('console', (line) => logged.push(line.text()));
  page.on('pageerror', (error) => logged.push(error.message));
  page.on('request', (request) => urls.push(request.url()));
  const server = await install(page);
  await openQueue(page);
  await chooseFilter(page, 'All');
  await button(page, `Approve, ${maria}`).click();
  await expect(message(page)).toHaveText(`Access approved for ${maria}.`);
  server.nextDecision = () => ({ status: 503, body: {} });
  await button(page, 'Approve, devon.reed@example.com').click();
  await expect(message(page)).toHaveText(uncertain('devon.reed@example.com'));
  const stored = await page.evaluate(async () => JSON.stringify({
    local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie,
    databases: (await indexedDB.databases()).map((d) => d.name), history: history.state,
  }));
  const personal = new RegExp(people().flatMap((r) => [r.email, r.uid, r.display_name]).filter(Boolean).join('|'));
  for (const text of [stored, page.url(), await page.title(), ...urls, ...logged]) expect(text).not.toMatch(personal);
  expect(server.api.blocked).toEqual([]);
  expect([...new Set(server.api.calls.filter((c) => c.path.startsWith('/v1/admin/')).map((c) => c.path))].sort()).toEqual([PATHS.decide, PATHS.list].sort());
});
