import { expect, test, type Page } from '@playwright/test';
import { ok } from './support/api';
import {
  expectScreen, composer, expectFocusOn, FlowApi, focused, historyWith, install, LIBRARY_TITLE, REPLY, setAccount, shot, sizes,
  tabCycle, tabTo, writeTabLog, type FocusStop,
} from './support/flow';
import { beat, caption } from './support/pr-demo';
import { STUB } from './support/states';

// #45 R1 (AC1, web): the core flow with the keyboard only. After page.goto, nothing here clicks: every
// move is Tab, Shift+Tab, Enter, Space, Escape or typing, through page.keyboard. Every Tab stop is
// checked for a visible focus indicator (2.4.7), its contrast (1.4.11, 3:1) and that it is not
// hidden by other content (2.4.11); those checks are soft, so one defect doesn't hide the next.
// Dialogs must take focus, keep Tab inside, close on Escape and give focus back. The Tab path of
// every screen is written to results/tab-order-*.md. Screenshots show the focus ring on each screen.
// The Google button on sign-in is the harness's stand-in for Google's own iframe button, which is
// Google's code and can't run here; only the app's own controls are judged.

const press = (page: Page, key: string) => page.keyboard.press(key);

async function expectDialogTrap(page: Page, name: string) {
  const dialog = page.getByRole('dialog', { name });
  await expect(dialog).toBeVisible();
  const seen: FocusStop[] = [];
  for (const key of ['Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab', 'Shift+Tab']) {
    await press(page, key);
    const stop = await focused(page);
    seen.push(stop!);
    expect(stop?.inDialog, `${name}: focus stays inside the dialog (${key})`).toBe(true);
  }
  return seen;
}

test('AC1 · keyboard only: sign-in → library → preparation → text session → end → report → export → leave → history → account → delete dialog', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  const flow = new FlowApi();
  flow.scores = () => ok(historyWith(true));
  await install(page, flow);
  await page.goto('/sign-in');
  await page.getByRole('button', { name: STUB }).waitFor();
  await caption(page, 'AC1 · Keyboard only: Tab, Shift+Tab, Enter, Space, Escape. No mouse from here on.', 1200);
  await setAccount(page);

  // Sign-in
  await tabTo(page, /Continue with Google/, 'sign-in');
  await press(page, 'Enter');
  await expectScreen(page, LIBRARY_TITLE);
  await expect(page.getByRole('button', { name: /View scenario: Jordan/ })).toBeVisible();

  // Library
  await caption(page, 'Library: Tab to a scenario card, Enter opens it', 600);
  await tabTo(page, /View scenario: Jordan, Routine intake/, 'library');
  await shot(page, 'kb-01-library-focus');
  await beat(page);
  await press(page, 'Enter');
  await expectScreen(page, 'Prepare to meet Jordan');

  // Preparation
  await caption(page, 'Preparation: Start in text with Enter', 600);
  await tabTo(page, /^Start in text$/, 'preparation');
  await shot(page, 'kb-02-preparation-focus');
  await beat(page);
  await press(page, 'Enter');

  // Text session: focus lands in the message box.
  await expect(composer(page)).toBeVisible();
  await expectFocusOn(page, /^Your response$/, 'the message box');
  await expect(composer(page)).toBeFocused();
  await caption(page, 'Session: focus starts in the message box; Ctrl+Enter or Tab → Send', 600);
  await page.keyboard.type('What brings you in today?');
  await tabTo(page, /^Send message$|^Send$/, 'session: message box → Send');
  await shot(page, 'kb-03-session-send-focus');
  await press(page, 'Enter');
  await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
  await expect(composer(page)).toBeFocused();
  await page.keyboard.type('It sounds like exams are weighing on you.');
  await press(page, 'Control+Enter');
  await expect(page.getByText(REPLY, { exact: true })).toHaveCount(2);
  await beat(page);

  // The conversation log takes focus so it can be scrolled from the keyboard (2.1.1).
  const logStop = await tabTo(page, /Practice conversation|Jordan · turn/, 'session: Shift+Tab to the conversation log', { back: true });
  await shot(page, 'kb-04-session-log-focus');
  expect.soft(logStop.role).toBe('log');
  await press(page, 'ArrowUp');

  // End session: dialog, trap, Escape returns focus to End session.
  await caption(page, 'End session: the dialog takes focus, keeps Tab inside, Escape gives it back', 600);
  await tabTo(page, /^End session$/, 'session: Shift+Tab to End session', { back: true });
  await shot(page, 'kb-05-session-end-focus');
  await press(page, 'Enter');
  await expectFocusOn(page, /^Keep practicing$/, 'Keep practicing (the safe choice)');
  await shot(page, 'kb-06-end-dialog-focus');
  await expectDialogTrap(page, 'End this session?');
  await press(page, 'Escape');
  await expect(page.getByRole('dialog', { name: 'End this session?' })).toHaveCount(0);
  await expectFocusOn(page, /^End session$/, 'End session again after Escape');
  await beat(page);
  await press(page, 'Enter');
  await expectFocusOn(page, /^Keep practicing$/, 'Keep practicing');
  await press(page, 'Shift+Tab');
  await expectFocusOn(page, /^End session$/, 'the dialog\'s End session');
  expect((await focused(page))?.inDialog).toBe(true);
  await press(page, 'Enter');

  // Report
  await expectScreen(page, 'Your feedback report');
  await expectFocusOn(page, /Your feedback report/, 'the report heading');
  await caption(page, 'Report: Export with Enter; Leave report asks first', 600);
  await tabTo(page, /^Export report to device$/, 'report');
  await shot(page, 'kb-07-report-export-focus');
  await press(page, 'Enter');
  await beat(page);
  await tabTo(page, /^Leave report$/, 'report: Export → Leave report');
  await press(page, 'Enter');
  const leave = page.getByRole('dialog', { name: 'Leave this report?' });
  await expect(leave).toBeVisible();
  await expect.poll(async () => (await focused(page))?.inDialog, { message: 'focus moves into the leave dialog' }).toBe(true);
  await shot(page, 'kb-08-leave-dialog-focus');
  await expectDialogTrap(page, 'Leave this report?');
  await press(page, 'Escape');
  await expect(leave).toHaveCount(0);
  await expectFocusOn(page, /^Leave report$/, 'Leave report after Escape');
  await press(page, 'Enter');
  await expect(leave).toBeVisible();
  await tabTo(page, /^Leave and view scores$/, 'leave dialog', { max: 6 });
  await beat(page);
  await press(page, 'Enter');

  // Score history (populated)
  await expect(page.getByRole('heading', { level: 1, name: 'Your practice over time' })).toBeVisible();
  await caption(page, 'Score history: each session row opens and closes with Enter or Space', 600);
  const row = await tabTo(page, /^Session 4,/, 'history (populated)');
  await shot(page, 'kb-09-history-row-focus');
  expect.soft(row.outline, 'history row: visible focus indicator (2.4.7)').not.toBe('none');
  const first = page.getByRole('button', { name: /^Session 4,/ });
  const before = await first.getAttribute('aria-expanded');
  await press(page, 'Enter');
  await expect(first).not.toHaveAttribute('aria-expanded', before ?? 'true');
  await press(page, 'Space');
  await expect(first).toHaveAttribute('aria-expanded', before ?? 'true');
  await beat(page);

  // Account through the header
  await tabTo(page, /^Account$/, 'history → header Account');
  await shot(page, 'kb-10-tabbar-focus');
  await press(page, 'Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible();

  // Delete-account dialog: cancel with Escape, then with Cancel; focus returns each time.
  await caption(page, 'Account: Delete account opens a dialog; Escape and Cancel both return focus', 600);
  await tabTo(page, /^Delete account$/, 'account');
  await shot(page, 'kb-11-account-delete-focus');
  await press(page, 'Enter');
  await expectFocusOn(page, /^Cancel$/, 'Cancel (the safe choice)');
  await shot(page, 'kb-12-delete-dialog-focus');
  await expectDialogTrap(page, 'Delete your account?');
  await press(page, 'Escape');
  await expect(page.getByRole('dialog', { name: 'Delete your account?' })).toHaveCount(0);
  await expectFocusOn(page, /^Delete account$/, 'Delete account after Escape');
  await press(page, 'Enter');
  await expectFocusOn(page, /^Cancel$/, 'Cancel');
  await press(page, 'Enter');
  await expect(page.getByRole('dialog', { name: 'Delete your account?' })).toHaveCount(0);
  await expectFocusOn(page, /^Delete account$/, 'Delete account after Cancel');
  expect(flow.count('/v1/account/deletion')).toBe(0);
  await beat(page);
  writeTabLog('tab-order-desktop.md');
});

test('R1 · keyboard only, phone width: resistant client through to the report, and empty history', async ({ page }) => {
  await page.setViewportSize(sizes.mobile);
  const flow = new FlowApi();
  await install(page, flow);
  await page.goto('/sign-in');
  await page.getByRole('button', { name: STUB }).waitFor();
  await setAccount(page);
  await tabTo(page, /Continue with Google/, 'mobile sign-in');
  await press(page, 'Enter');
  await expect(page.getByRole('button', { name: /View scenario: Alex/ })).toBeVisible();

  // Empty history first, from the tab bar.
  await tabTo(page, /^Score history$/, 'mobile library → Score history tab');
  await press(page, 'Enter');
  await expect(page.getByTestId('history-empty')).toBeVisible();
  const empty = await tabCycle(page, 'mobile history (empty): full Tab cycle');
  expect(empty.some((s) => /Browse|scenario|practice/i.test(s.name))).toBe(true);
  await shot(page, 'kb-13-history-empty-mobile');
  await tabTo(page, /^Library$/, 'mobile history → Library tab');
  await press(page, 'Enter');
  await expectScreen(page, LIBRARY_TITLE);

  await tabTo(page, /View scenario: Alex, Resistant client/, 'mobile library');
  await shot(page, 'kb-14-library-mobile');
  await press(page, 'Enter');
  await expectScreen(page, 'Prepare to meet Alex');
  await tabTo(page, /^Start in text$/, 'mobile preparation');
  await press(page, 'Enter');
  await expect(composer(page)).toBeFocused();
  await page.keyboard.type('What would make today useful for you?');
  await press(page, 'Control+Enter');
  await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
  await shot(page, 'kb-15-session-mobile');
  await tabTo(page, /^End session$/, 'mobile session → End session', { back: true });
  await press(page, 'Enter');
  await expectFocusOn(page, /^Keep practicing$/, 'Keep practicing');
  await press(page, 'Shift+Tab');
  await press(page, 'Enter');
  await expectScreen(page, 'Your feedback report');
  await tabTo(page, /^Export report to device$/, 'mobile report');
  await shot(page, 'kb-16-report-mobile');
  writeTabLog('tab-order-mobile.md');
});

test('R1 · keyboard only: access states (request, check again, denied, error)', async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  const flow = new FlowApi('missing');
  await install(page, flow);
  await page.goto('/sign-in');
  await page.getByRole('button', { name: STUB }).waitFor();
  await setAccount(page);
  await tabTo(page, /Continue with Google/, 'access: sign-in');
  await press(page, 'Enter');
  await expectScreen(page, 'Request access');
  await tabTo(page, /^Request access$/, 'access: missing');
  await shot(page, 'kb-17-access-request-focus');
  await press(page, 'Enter');
  await expectScreen(page, 'Waiting for approval');
  expect(flow.count('/v1/access/request')).toBe(1);
  await tabTo(page, /^Check again$/, 'access: pending');
  await shot(page, 'kb-18-access-pending-focus');
  flow.api.setAccess('a', 'denied');
  await press(page, 'Enter');
  await expectScreen(page, 'Access not granted');
  const denied = await tabCycle(page, 'access: denied, full Tab cycle');
  expect(denied.some((s) => /Sign out/i.test(s.name))).toBe(true);
  await shot(page, 'kb-19-access-denied');
  writeTabLog('tab-order-access.md');
});
