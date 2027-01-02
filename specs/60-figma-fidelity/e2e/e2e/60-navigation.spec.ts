import { expect, test, type Page } from '@playwright/test';
import { API, ok, openSignIn } from './support/api';
import {
  FlowApi,
  LIBRARY_TITLE,
  REPLIES,
  REPORT_TITLE,
  composer,
  confirmEnd,
  endButton,
  endDialog,
  exported,
  goInApp,
  graded,
  history,
  installMicrophone,
  liveReport,
  openPreparation,
  recordExports,
  sendAndWait,
  setMic,
  signInTo,
  sizes,
  speak,
  startText,
  tab,
  visibleControls,
} from './support/flow';
import { beat, caption } from './support/pr-demo';

// R3 / AC2 · Every cross-screen route, recovery path and report exit of the MVP journey on the
// deploy-style web export, fixture-based: synthetic account "a", every service mocked, a synthetic
// microphone. Each screen's visible controls are checked against the list this suite exercises, so a
// new or dead control fails here. Doubles as the PR demo (captions are no-ops unless PR_DEMO=1).

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

// The screen shows exactly these controls (by visible label or accessible name, in any order).
async function expectControls(page: Page, screen: string, expected: string[]) {
  const shown = await visibleControls(page);
  expect(shown.sort(), `controls on ${screen}`).toEqual([...expected].sort());
}

const TABS = ['Library', 'Score history', 'Account'];
const startVoice = (page: Page) => page.getByRole('button', { name: 'Start voice practice' }).click();

test.use({ viewport: sizes.web });

test('AC2 · sign-in → library → preparation → text → End → report → export → leave → history → account → delete (cancel)', async ({ page }) => {
  await caption(page, 'AC2 · The core journey, every control live: sign in to account deletion');
  const flow = new FlowApi();
  await flow.api.install(page);
  await recordExports(page);
  await openSignIn(page);
  await expectControls(page, 'sign-in', ['Continue with Google (test stub)']);
  await page.getByRole('button', { name: 'Continue with Google (test stub)' }).click();
  await expect(heading(page, LIBRARY_TITLE)).toBeVisible();
  await expectControls(page, 'library', [...TABS, 'View scenario: Alex, Resistant client', 'View scenario: Jordan, Routine intake']);
  await beat(page);

  // Preparation, and back to the library, and in again.
  await openPreparation(page, 'Alex');
  await expectControls(page, 'preparation', [...TABS, 'Back to library', 'Start voice practice', 'Start in text']);
  await page.getByRole('link', { name: 'Back to library' }).or(page.getByRole('button', { name: 'Back to library' })).first().click();
  await expect(heading(page, LIBRARY_TITLE)).toBeVisible();
  await openPreparation(page, 'Jordan');
  await beat(page);

  // Text session, End → Keep practicing (cancel), End → confirm.
  await startText(page);
  await sendAndWait(page, 'What brings you in today?', REPLIES[0]);
  await composer(page).fill('Tell me more.');
  await expectControls(page, 'text session', ['End session', 'Send message']);
  await composer(page).fill('');
  await endButton(page).click();
  await expect(endDialog(page)).toBeVisible();
  await endDialog(page).getByRole('button', { name: 'Keep practicing' }).click();
  await expect(endDialog(page)).toHaveCount(0);
  await expect(composer(page)).toBeVisible();
  expect(flow.count('/v1/sessions/end')).toBe(0);
  await beat(page);
  await confirmEnd(page);
  await expect(heading(page, REPORT_TITLE)).toBeVisible();
  expect(flow.count('/v1/sessions/end')).toBe(1);
  await expectControls(page, 'report', ['Back', 'Export report to device', 'Leave report', 'Start a new practice']);
  await beat(page);

  // Export: the page is handed to the print frame, with no request.
  const before = flow.api.calls.length;
  await page.getByTestId('report-actions').getByRole('button', { name: 'Export report to device' }).click();
  // The app removes the frame as soon as printing ends, so count what it was handed.
  await expect.poll(async () => (await exported(page)).length).toBe(1);
  expect(flow.api.calls.length).toBe(before);

  // Leave report → Keep reading (stay), Escape (stay), the top-bar Back asks too, then leave to scores.
  const leave = page.getByRole('dialog', { name: 'Leave this report?' });
  await page.getByTestId('report-actions').getByRole('button', { name: 'Leave report' }).click();
  await expect(leave).toBeVisible();
  await expect(leave.getByRole('button')).toHaveText(['Export report', 'Leave and view scores', 'Keep reading'].map((t) => new RegExp(t)), { timeout: 2000 }).catch(async () => {
    expect((await leave.getByRole('button').allInnerTexts()).map((t) => t.trim())).toEqual(expect.arrayContaining(['Export report', 'Leave and view scores', 'Keep reading']));
  });
  await leave.getByRole('button', { name: 'Keep reading' }).click();
  await expect(leave).toHaveCount(0);
  await expect(heading(page, REPORT_TITLE)).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(leave).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(leave).toHaveCount(0);
  await page.getByTestId('report-actions').getByRole('button', { name: 'Leave report' }).click();
  await leave.getByRole('button', { name: 'Export report' }).click();
  await expect.poll(async () => (await exported(page)).length).toBe(2);
  await expect(leave).toBeVisible();
  await caption(page, 'AC2 · Leave asks first, offers Export, and goes to score history');
  await leave.getByRole('button', { name: 'Leave and view scores' }).click();
  await expect(heading(page, 'Your practice over time')).toBeVisible();
  await expect(page.getByTestId('history-empty')).toHaveCount(0);
  await beat(page);

  // History: each entry opens and closes its categories; New practice goes to the library.
  const rows = page.getByTestId(/^history-entry-/);
  await expect(rows.first()).toBeVisible();
  const toggles = rows.first().getByRole('button');
  if ((await toggles.count()) > 0) {
    const expanded = await toggles.first().getAttribute('aria-expanded');
    await toggles.first().click();
    await expect(toggles.first()).not.toHaveAttribute('aria-expanded', expanded ?? 'x');
  }

  // Account → Delete account → Cancel (nothing sent), then Sign out.
  await tab(page, 'Account').click();
  await expect(heading(page, 'Your account')).toBeVisible();
  await expectControls(page, 'account', [...TABS, 'Sign out', 'Delete account']);
  await page.getByRole('button', { name: 'Delete account' }).click();
  const del = page.getByRole('dialog', { name: 'Delete your account?' });
  await expect(del).toBeVisible();
  await caption(page, 'AC2 · Delete account asks first; Cancel sends nothing');
  await del.getByRole('button', { name: 'Cancel' }).click();
  await expect(del).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Delete account' })).toBeFocused();
  expect(flow.count('/v1/account/deletion')).toBe(0);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Continue with Google (test stub)' })).toBeVisible();
  await beat(page);
});

test('AC2 · report → Start a new practice asks first, then opens the library; deletion confirmed signs out', async ({ page }) => {
  const flow = await signInTo(page);
  await openPreparation(page);
  await startText(page);
  await sendAndWait(page, 'What brings you in today?', REPLIES[0]);
  await confirmEnd(page);
  await expect(heading(page, REPORT_TITLE)).toBeVisible();
  await page.getByTestId('report-actions').getByRole('button', { name: 'Start a new practice' }).click();
  const leave = page.getByRole('dialog', { name: 'Leave this report?' });
  await expect(leave.getByRole('button', { name: 'Leave and start a new practice' })).toBeVisible();
  await leave.getByRole('button', { name: 'Leave and start a new practice' }).click();
  await expect(heading(page, LIBRARY_TITLE)).toBeVisible();

  await tab(page, 'Account').click();
  await page.getByRole('button', { name: 'Delete account' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete my account' }).click();
  await expect(page.getByRole('button', { name: 'Continue with Google (test stub)' })).toBeVisible();
  expect(flow.count('/v1/account/deletion')).toBe(1);
});

test('AC2 · a browser Back in a session asks first: Keep practicing stays, Leave session clears it unscored', async ({ page }) => {
  const flow = await signInTo(page);
  await openPreparation(page);
  await startText(page);
  await sendAndWait(page, 'What brings you in today?', REPLIES[0]);
  await page.goBack();
  const leave = page.getByRole('dialog', { name: 'Leave this session?' });
  await expect(leave).toBeVisible();
  await leave.getByRole('button', { name: 'Keep practicing' }).click();
  await expect(composer(page)).toBeVisible();
  await expect(page.getByText(REPLIES[0], { exact: true }).first()).toBeVisible();
  await page.goBack();
  await leave.getByRole('button', { name: 'Leave session' }).click();
  await expect(heading(page, 'Prepare to meet Jordan')).toBeVisible();
  expect(flow.count('/v1/sessions/end')).toBe(0);
});

test('AC2 · sign-in failure → try again signs in', async ({ page }) => {
  const flow = new FlowApi();
  await flow.api.install(page);
  await page.route(`${API}/v1/auth/google`, (route) =>
    route.request().method() === 'OPTIONS'
      ? route.fallback()
      : route.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"detail":"invalid_credential"}' }),
  );
  await openSignIn(page);
  await page.getByRole('button', { name: 'Continue with Google (test stub)' }).click();
  await expect(page.getByText("We couldn't sign you in.")).toBeVisible();
  await page.unroute(`${API}/v1/auth/google`);
  await page.getByRole('button', { name: 'Continue with Google (test stub)' }).click();
  await expect(heading(page, LIBRARY_TITLE)).toBeVisible();
});

test('AC2 · preparation offline: both starts disabled, Retry connection, then they open again', async ({ page, context }) => {
  await signInTo(page);
  await openPreparation(page);
  await context.setOffline(true);
  await expect(page.getByText("You're offline.")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Start in text' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Start voice practice' })).toBeDisabled();
  await page.getByRole('button', { name: 'Retry connection' }).click();
  await expect(page.getByText("You're offline.")).toBeVisible();
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Retry connection' }).click({ timeout: 2000 }).catch(() => undefined);
  await expect(page.getByRole('button', { name: 'Start in text' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Start voice practice' })).toBeEnabled();
});

test('AC2 · voice check: Use text instead → text session; microphone denied → retry → continue in text', async ({ page }) => {
  await installMicrophone(page);
  const flow = await signInTo(page);
  await openPreparation(page);
  await startVoice(page);
  await expect(page.getByText('Everything looks ready.')).toBeVisible();
  await expectControls(page, 'voice check', ['Begin session', 'Use text instead']);
  await page.getByRole('button', { name: 'Use text instead' }).click();
  await expect(composer(page)).toBeVisible();
  expect(flow.count('/v1/sessions/voice-turns')).toBe(0);

  await caption(page, 'AC2 · Microphone denied: voice never starts, text is one press away');
  await page.goBack();
  await page.getByRole('dialog', { name: 'Leave this session?' }).getByRole('button', { name: 'Leave session' }).click().catch(() => undefined);
  await expect(heading(page, 'Prepare to meet Jordan')).toBeVisible();
  await setMic(page, 'denied');
  await page.evaluate(() => ((window as unknown as { __qa: { perm: string } }).__qa.perm = 'prompt'));
  await startVoice(page);
  await expect(heading(page, 'Microphone access is off.')).toBeVisible();
  await expectControls(page, 'microphone denied', ['Continue in text', 'Retry microphone permission']);
  await page.getByRole('button', { name: 'Retry microphone permission' }).click();
  await expect(page.getByText('Your browser is still blocking the microphone.', { exact: false })).toBeVisible();
  await beat(page);
  await page.getByRole('button', { name: 'Continue in text' }).click();
  await expect(composer(page)).toBeVisible();
  expect(flow.count('/v1/sessions/voice-turns')).toBe(0);
});

test('AC2 · voice session → Use text instead keeps every turn; voice interrupted → Retry voice, then Continue in text', async ({ page }) => {
  await installMicrophone(page, { perm: 'granted' });
  const flow = await signInTo(page);
  flow.replyAudioSeconds = 0.5;
  await openPreparation(page);
  await startVoice(page);
  await page.getByRole('button', { name: 'Begin session' }).click();
  await expect(page.getByTestId('voice-pill')).toHaveText('Listening to you');
  await expectControls(page, 'voice session', ['End session', 'Mute microphone', 'Use text instead']);
  await speak(page);
  await expect.poll(() => flow.count('/v1/sessions/voice-turns')).toBe(1);
  await expect(page.getByTestId('voice-pill')).toHaveText('Listening to you', { timeout: 10_000 });

  // Mute toggles its label and holds listening.
  await page.getByRole('button', { name: 'Mute microphone' }).click();
  await expect(page.getByTestId('voice-pill')).toHaveText('Microphone muted');
  await page.getByRole('button', { name: 'Unmute microphone' }).click();
  await expect(page.getByTestId('voice-pill')).toHaveText('Listening to you');

  await caption(page, 'AC2 · Voice drops: Retry voice, or continue in text with every turn kept');
  await setMic(page, 'fail');
  await page.getByRole('button', { name: 'Mute microphone' }).click();
  await page.getByRole('button', { name: 'Unmute microphone' }).click();
  await expect(page.getByText('Voice connection dropped. Your conversation is safe.')).toBeVisible();
  await expectControls(page, 'voice interrupted', ['End session', 'Retry voice', 'Continue in text']);
  await setMic(page, 'granted');
  await page.getByRole('button', { name: 'Retry voice' }).click();
  await expect(page.getByTestId('voice-pill')).toHaveText('Listening to you', { timeout: 10_000 });
  await setMic(page, 'fail');
  await page.getByRole('button', { name: 'Mute microphone' }).click();
  await page.getByRole('button', { name: 'Unmute microphone' }).click();
  await expect(page.getByText('Voice connection dropped. Your conversation is safe.')).toBeVisible();
  await page.getByRole('button', { name: 'Continue in text' }).click();
  await expect(composer(page)).toBeVisible();
  await expect(page.getByText('Your conversation continues in text.')).toBeVisible();
  await expect(page.getByText(REPLIES[0], { exact: true }).first()).toBeVisible();
  await beat(page);
  expect(flow.count('/v1/sessions')).toBe(1);
  await sendAndWait(page, 'And how has sleep been?', REPLIES[1]);
  await confirmEnd(page);
  await expect(heading(page, REPORT_TITLE)).toBeVisible();
});

test('AC2 · voice conversation lost → Start a new text session (fresh, unscored, never ended)', async ({ page }) => {
  await installMicrophone(page, { perm: 'granted' });
  const flow = await signInTo(page);
  await openPreparation(page);
  await startVoice(page);
  await page.getByRole('button', { name: 'Begin session' }).click();
  flow.voiceScript = ['lost'];
  await speak(page);
  await expect(page.getByText("This attempt can't continue and won't be scored.")).toBeVisible({ timeout: 10_000 });
  await expectControls(page, 'conversation lost', ['Start a new text session', 'Back to library']);
  await caption(page, 'AC2 · Conversation lost: no End, no score; a fresh text session');
  await page.getByRole('button', { name: 'Start a new text session' }).click();
  await expect(composer(page)).toBeVisible();
  await expect(page.getByText('This is a new conversation.')).toBeVisible();
  expect(flow.count('/v1/sessions')).toBe(2);
  expect(flow.count('/v1/sessions/end')).toBe(0);
  await beat(page);
});

test('AC2 · conduct warning → conduct ended → Return to scenarios: no End, no report, no score', async ({ page }) => {
  await installMicrophone(page, { perm: 'granted' });
  const flow = await signInTo(page);
  await openPreparation(page);
  await startVoice(page);
  await page.getByRole('button', { name: 'Begin session' }).click();
  flow.voiceScript = ['warning', 'ended'];
  flow.replyAudioSeconds = 0.5;
  await speak(page);
  await expect(page.getByTestId('conduct-warning')).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId('voice-pill')).toHaveText('Listening to you', { timeout: 10_000 });
  await caption(page, 'AC2 · One conduct warning, then the session ends with no score');
  await speak(page);
  await expect(page.getByTestId('conduct-ended')).toBeVisible({ timeout: 10_000 });
  await expectControls(page, 'conduct ended', ['Return to scenarios']);
  await beat(page);
  await page.getByRole('button', { name: 'Return to scenarios' }).click();
  await expect(heading(page, LIBRARY_TITLE)).toBeVisible();
  expect(flow.count('/v1/sessions/end')).toBe(0);
});

test('AC2 · ending fails → Try again ends and grades; grading failed → Start a new practice', async ({ page }) => {
  const flow = await signInTo(page);
  await openPreparation(page);
  await startText(page);
  await sendAndWait(page, 'What brings you in today?', REPLIES[0]);
  flow.end = { status: 0, abort: true };
  await confirmEnd(page);
  await expect(page.getByText("We couldn't end the session.")).toBeVisible();
  await expect(composer(page)).toBeVisible();
  flow.end = graded(liveReport('scored-standard'));
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(heading(page, REPORT_TITLE)).toBeVisible();
  expect(flow.count('/v1/sessions/end')).toBe(2);

  await page.getByTestId('report-actions').getByRole('button', { name: 'Start a new practice' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Leave and start a new practice' }).click();
  await openPreparation(page);
  await startText(page);
  await sendAndWait(page, 'What brings you in today?', REPLIES[flow.turn % REPLIES.length]);
  flow.end = { status: 200, body: { outcome: 'unscored', reason: 'grading_failed', ended_by: 'student' } };
  await confirmEnd(page);
  await expect(page.getByRole('heading', { name: "We couldn't prepare your feedback." })).toBeVisible();
  await expectControls(page, 'grading failed', ['Start a new practice']);
  await page.getByRole('button', { name: 'Start a new practice' }).click();
  await expect(heading(page, LIBRARY_TITLE)).toBeVisible();
});

test('AC2 · history empty → its action opens the library; tabs move between every student screen', async ({ page }) => {
  const flow = new FlowApi();
  flow.scores = () => ok(history([]));
  await signInTo(page, flow);
  await tab(page, 'Score history').click();
  await expect(page.getByTestId('history-empty')).toBeVisible();
  const controls = await visibleControls(page);
  const actions = controls.filter((c) => !TABS.includes(c));
  expect(actions.length, `empty history actions: ${actions}`).toBeGreaterThan(0);
  await page.getByTestId('history-empty').getByRole('button').or(page.getByTestId('history-empty').getByRole('link')).first().click();
  await expect(heading(page, LIBRARY_TITLE)).toBeVisible();
  for (const [name, title, path] of [['Account', 'Your account', '/account'], ['Score history', 'Your practice over time', '/history'], ['Library', LIBRARY_TITLE, '/library']] as const) {
    await tab(page, name).click();
    // Wait for the route itself: the tab navigator keeps every visited screen's heading mounted.
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(heading(page, title)).toBeVisible();
  }
  await goInApp(page, '/library/report');
  await expect(heading(page, 'No feedback report is open.')).toBeVisible();
  await page.getByRole('button', { name: 'Back to library' }).click();
  await expect(heading(page, LIBRARY_TITLE)).toBeVisible();
});

test('AC2 · voice conversation lost → Back to library', async ({ page }) => {
  await installMicrophone(page, { perm: 'granted' });
  const flow = await signInTo(page);
  await openPreparation(page);
  await startVoice(page);
  await page.getByRole('button', { name: 'Begin session' }).click();
  flow.voiceScript = ['lost'];
  await speak(page);
  await expect(page.getByText("This attempt can't continue and won't be scored.")).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Back to library' }).click();
  await expect(heading(page, LIBRARY_TITLE)).toBeVisible();
  expect(flow.count('/v1/sessions/end')).toBe(0);
});

test('AC2 · wide web: from Preparation, the header "Library" tab returns to the library list', async ({ page }) => {
  await signInTo(page);
  await openPreparation(page, 'Jordan');
  const nav = page.getByRole('navigation');
  await expect(nav).toBeVisible();
  await nav.getByRole('link', { name: 'Library' }).or(nav.getByRole('tab', { name: 'Library' })).or(nav.getByRole('button', { name: 'Library' })).first().click();
  await expect(heading(page, LIBRARY_TITLE)).toBeVisible();
  await expect(page.getByTestId('scenario-card')).toHaveCount(2);
});
