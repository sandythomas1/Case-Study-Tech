import { expect, test, type Locator, type Page } from '@playwright/test';
import { ok, outage, type Reply } from './support/api';
import { describeStop, expectScreen, focused, FlowApi, historyWith, library, LIBRARY_TITLE } from './support/flow';
import { beat, caption } from './support/pr-demo';
import { signInAs, toLibrary, toPreparation, toReport } from './support/states';

// #241: a button that works for a moment must not lose the keyboard user's place. Each test presses the
// button with Enter in a real browser, waits for the answer and looks at where focus is. Every service is
// mocked and all data is synthetic.

const LATE = 400;
const PROBE = process.env.PROBE === '1';

// In-app navigation: the section is a header link on a wide screen and a tab on a narrow one (#60).
const openSection = (page: Page, name: 'Score history' | 'Account') =>
  page.getByRole('link', { name, exact: true }).or(page.getByRole('tab', { name, exact: true })).first().click();

// Presses `button` from the keyboard and returns once `done` holds.
async function pressWithEnter(page: Page, button: Locator, done: () => Promise<unknown>) {
  await button.focus();
  await beat(page, 700);
  await page.keyboard.press('Enter');
  await done();
  await page.waitForTimeout(350);
}

// The names of controls that draw the app's 3 px ring without having focus.
const strayRings = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('button, a, [role="button"], [role="link"]'))
      .filter((el) => el !== document.activeElement && el.checkVisibility() && getComputedStyle(el).outlineStyle === 'solid' && parseFloat(getComputedStyle(el).outlineWidth) >= 3)
      .map((el) => el.innerText.trim()),
  );

async function expectPlaceKept(page: Page, name: RegExp, what: string) {
  const stop = await focused(page);
  const stray = await strayRings(page);
  if (PROBE) {
    console.log(`PROBE ${what}: focus ${describeStop(stop)}${stray.length ? ` | stray ring: ${stray.join(', ')}` : ''}`);
    return;
  }
  expect(describeStop(stop), `${what}: focus`).toMatch(name);
  expect(stop!.inViewport && !stop!.obscured, `${what}: the focused element is in view`).toBe(true);
  expect(stray, `${what}: no ring on a control without focus`).toEqual([]);
  await beat(page, 900);
}

const exportsDone = (page: Page, count: number) => () =>
  expect.poll(() => page.evaluate(() => (window as unknown as { __exports?: number }).__exports ?? 0)).toBe(count);

// Counts the pages handed to the print frame, and can make printing fail.
async function watchExports(page: Page) {
  await page.addInitScript(() => {
    const store = window as unknown as { __exports?: number; __failExport?: boolean };
    const srcdoc = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc')!;
    Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', {
      ...srcdoc,
      set(this: HTMLIFrameElement, value: string) {
        store.__exports = (store.__exports ?? 0) + 1;
        srcdoc.set!.call(this, value);
      },
    });
    const inner = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow')!;
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
      ...inner,
      get(this: HTMLIFrameElement) {
        return store.__failExport ? null : inner.get!.call(this);
      },
    });
  });
}

test('AC1 · Export on the report: focus stays on Export when it works and when it fails @demo', async ({ page }) => {
  await watchExports(page);
  await caption(page, 'AC1 · Export from the keyboard: focus stays on the button', 0);
  await toReport(page);
  const button = page.getByTestId('report-actions').getByRole('button', { name: 'Export report to device' });
  await pressWithEnter(page, button, exportsDone(page, 1));
  await expectPlaceKept(page, /^button "Export report to device"$/, 'export, success');
  await page.evaluate(() => ((window as unknown as { __failExport: boolean }).__failExport = true));
  await pressWithEnter(page, button, exportsDone(page, 2));
  await expectPlaceKept(page, /^button "Export report to device"$/, 'export, failure');
});

test('AC1 · Export in the leave dialog: focus stays on Export', async ({ page }) => {
  await watchExports(page);
  await caption(page, 'AC1 · Export from the leave dialog: focus stays in the dialog', 0);
  await toReport(page);
  await page.getByTestId('report-actions').getByRole('button', { name: 'Leave report' }).click();
  const dialog = page.getByRole('dialog', { name: 'Leave this report?' });
  await pressWithEnter(page, dialog.getByRole('button', { name: 'Export report' }), exportsDone(page, 1));
  await expectPlaceKept(page, /^button "Export report"$/, 'export in the dialog, success');
  await page.evaluate(() => ((window as unknown as { __failExport: boolean }).__failExport = true));
  await pressWithEnter(page, dialog.getByRole('button', { name: 'Export report' }), exportsDone(page, 2));
  await expectPlaceKept(page, /^button "Export report"$/, 'export in the dialog, failure');
});

test('AC1 · A deletion request that fails: focus stays on the button in the dialog @demo', async ({ page }) => {
  const flow = new FlowApi();
  flow.api.deletionReply = outage;
  await caption(page, 'AC1 · Delete account fails: focus stays on the button, ready to try again', 0);
  await toLibrary(page, flow);
  await openSection(page, 'Account');
  await page.getByRole('button', { name: 'Delete account' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete your account?' });
  const confirm = dialog.getByRole('button').filter({ hasNotText: 'Cancel' });
  flow.api.delayMs = LATE;
  await pressWithEnter(page, confirm, () => expect(dialog.getByRole('alert')).toBeVisible());
  await expectPlaceKept(page, /^button "(Delete|Request).*"$/, 'deletion failed');
});

test('AC1 · Score history: Try again keeps focus when it fails, and moves to the heading when it works @demo', async ({ page }) => {
  const flow = new FlowApi();
  flow.scores = () => outage;
  await caption(page, 'AC1 · Score history: Try again fails, focus stays; then it works, focus moves to the heading', 0);
  await toLibrary(page, flow);
  await openSection(page, 'Score history');
  const again = page.getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible();
  flow.api.delayMs = LATE;
  const before = flow.count('/v1/scores');
  await pressWithEnter(page, again, async () => {
    await expect.poll(() => flow.count('/v1/scores')).toBe(before + 1);
    await expect(again).toBeVisible({ timeout: 10_000 });
  });
  await page.waitForTimeout(LATE);
  await expectPlaceKept(page, /^button "Try again"$/, 'history, failed again');
  flow.scores = () => ok(historyWith(true));
  await pressWithEnter(page, again, () => expect(page.getByRole('button', { name: /^Session 4,/ })).toBeVisible());
  await expectPlaceKept(page, /^h1 "Your practice over time"$|^heading "Your practice over time"$/, 'history, loaded');
});

test('AC1 · Sign in, after the session expires: focus is on the heading @demo', async ({ page }) => {
  const flow = new FlowApi();
  await caption(page, 'AC1 · The session expires: focus moves to the Sign in heading', 0);
  await toLibrary(page, flow);
  flow.scores = () => ({ status: 401, body: { detail: 'invalid_token' } }) as Reply;
  const section = page.getByRole('link', { name: 'Score history', exact: true }).or(page.getByRole('tab', { name: 'Score history', exact: true })).first();
  await pressWithEnter(page, section, () => expectScreen(page, /Sign in/));
  await expectPlaceKept(page, /"Sign in to CaseStudy Tech"$/, 'sign-in after expiry');
});

test('AC1 · Library: Try again keeps focus when it fails, and moves to the heading when it works', async ({ page }) => {
  const flow = new FlowApi();
  flow.scenarios = () => outage;
  await signInAs(page, flow);
  const again = page.getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible();
  flow.api.delayMs = LATE;
  const before = flow.count('/v1/scenarios');
  await pressWithEnter(page, again, async () => {
    await expect.poll(() => flow.count('/v1/scenarios')).toBe(before + 1);
    await page.waitForTimeout(LATE);
    await expect(again).toBeVisible();
  });
  await expectPlaceKept(page, /^button "Try again"$/, 'library, failed again');
  flow.scenarios = () => ok(library);
  await pressWithEnter(page, again, () => expect(page.getByRole('button', { name: /View scenario: Jordan/ })).toBeVisible());
  await expectPlaceKept(page, new RegExp(`"${LIBRARY_TITLE.replace('?', '\\?')}"$`), 'library, loaded');
});

test('AC1 · Preparation: Try again keeps focus when it fails, and moves to the heading when it works', async ({ page }) => {
  const flow = new FlowApi();
  await toLibrary(page, flow);
  flow.scenarios = () => outage;
  await page.getByRole('button', { name: /View scenario: Jordan/ }).click();
  const again = page.getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible();
  flow.api.delayMs = LATE;
  const before = flow.count('/v1/scenarios');
  await pressWithEnter(page, again, async () => {
    await expect.poll(() => flow.count('/v1/scenarios')).toBe(before + 1);
    await page.waitForTimeout(LATE);
    await expect(again).toBeVisible();
  });
  await expectPlaceKept(page, /^button "Try again"$/, 'preparation, failed again');
  flow.scenarios = () => ok(library);
  await pressWithEnter(page, again, () => expect(page.getByRole('button', { name: 'Start in text' })).toBeVisible());
  await expectPlaceKept(page, /"Prepare to meet Jordan"$/, 'preparation, loaded');
});

test('AC1 · Sign out: focus is on the Sign in heading', async ({ page }) => {
  await toLibrary(page);
  await openSection(page, 'Account');
  await pressWithEnter(page, page.getByRole('button', { name: 'Sign out' }), () => expectScreen(page, /Sign in/));
  await expectPlaceKept(page, /"Sign in to CaseStudy Tech"$/, 'sign-in after signing out');
});

test('AC1 · Access: Check again keeps focus while the request is still pending', async ({ page }) => {
  const flow = new FlowApi('pending');
  await signInAs(page, flow);
  const check = page.getByRole('button', { name: /check/i });
  await expect(check).toBeVisible();
  flow.api.delayMs = LATE;
  const before = flow.api.count('GET', '/v1/access');
  await pressWithEnter(page, check, async () => {
    await expect.poll(() => flow.api.count('GET', '/v1/access')).toBeGreaterThan(before);
    await page.waitForTimeout(LATE);
  });
  await expectPlaceKept(page, /^button ".*[Cc]heck.*"$/, 'access, still pending');
});

test('AC1 · A session that could not start: Try again keeps focus', async ({ page }) => {
  const flow = new FlowApi();
  flow.start = outage;
  await toPreparation(page, flow);
  await page.getByRole('button', { name: 'Start in text' }).click();
  const again = page.getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible();
  flow.api.delayMs = LATE;
  const before = flow.count('/v1/sessions');
  await pressWithEnter(page, again, async () => {
    await expect.poll(() => flow.count('/v1/sessions')).toBe(before + 1);
    await page.waitForTimeout(LATE);
    await expect(again).toBeVisible();
  });
  await expectPlaceKept(page, /^button "Try again"$/, 'start, failed again');
});

test('AC1 · A reader who moved on stays where they are when the retry works', async ({ page }) => {
  const flow = new FlowApi();
  flow.scenarios = () => outage;
  await signInAs(page, flow);
  const again = page.getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible();
  flow.scenarios = () => ok(library);
  flow.api.delayMs = 1000;
  await again.focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+Tab');
  const moved = describeStop(await focused(page));
  expect(moved).toMatch(/"Account"$/);
  await expect(page.getByRole('button', { name: /View scenario: Jordan/ })).toBeVisible();
  await page.waitForTimeout(350);
  await expectPlaceKept(page, /"Account"$/, 'library, the reader moved on');
});

test('AC1 · Enter held down sends one request, however often it fails', async ({ page }) => {
  const flow = new FlowApi();
  flow.scores = () => outage;
  await toLibrary(page, flow);
  await openSection(page, 'Score history');
  const again = page.getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible();
  flow.api.delayMs = 150;
  const before = flow.count('/v1/scores');
  await again.focus();
  // A key held for two seconds: after the first, each keydown is a repeat.
  for (let held = 0; held < 40; held += 1) {
    await page.keyboard.down('Enter');
    await page.waitForTimeout(50);
  }
  await page.keyboard.up('Enter');
  await page.waitForTimeout(400);
  if (PROBE) console.log(`PROBE held Enter: ${flow.count('/v1/scores') - before} requests`);
  else expect(flow.count('/v1/scores')).toBe(before + 1);
  await expectPlaceKept(page, /^button "Try again"$/, 'history, Enter held down');
  await page.keyboard.press('Enter');
  await expect.poll(() => flow.count('/v1/scores')).toBe(before + 2);
});

test('AC2 · A busy button keeps its place, says it is busy and ignores more presses', async ({ page }) => {
  const flow = new FlowApi();
  flow.scores = () => outage;
  await toLibrary(page, flow);
  await openSection(page, 'Score history');
  const again = page.getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible();
  flow.api.delayMs = 1500;
  const before = flow.count('/v1/scores');
  await again.focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  const busy = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    return { name: el.innerText, disabled: el.getAttribute('aria-disabled'), busy: el.getAttribute('aria-busy') };
  });
  if (PROBE) console.log('PROBE while busy:', JSON.stringify(busy));
  else expect(busy).toEqual({ name: expect.stringMatching(/Loading/), disabled: 'true', busy: 'true' });
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await page.waitForTimeout(1800);
  expect(flow.count('/v1/scores')).toBe(before + 1);
});
