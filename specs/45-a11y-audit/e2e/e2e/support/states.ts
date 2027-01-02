import { expect, type Page } from '@playwright/test';
import { ok, outage } from './api';
import { composer, DEMEANING, expectScreen, FlowApi, historyWith, screenTitle, install, installMicrophone, LIBRARY_TITLE, REPLY, setAccount, speak, started, unscored } from './flow';

// #45: every screen and state of the core flow, reached the quickest way (mouse allowed here; the
// keyboard spec drives the same flow with the keyboard only). Each `reach` leaves the page showing
// the state, ready for an axe scan, an accessibility-tree capture or a screenshot.

export const STUB = 'Continue with Google (test stub)';

// A section's way in: a link in the header on a wide screen, a tab in the bottom bar on a narrow one (#60).
const section = (page: Page, name: 'Score history' | 'Account') =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).or(page.getByRole('tab', { name }));

export async function openSignIn(page: Page, flow: FlowApi) {
  await install(page, flow);
  await page.goto('/sign-in');
}

export async function signInAs(page: Page, flow: FlowApi) {
  await openSignIn(page, flow);
  await page.getByRole('button', { name: STUB }).waitFor();
  await setAccount(page);
  await page.getByRole('button', { name: STUB }).click();
}

export async function toLibrary(page: Page, flow = new FlowApi()) {
  await signInAs(page, flow);
  await expectScreen(page, LIBRARY_TITLE);
  await expect(page.getByRole('button', { name: /View scenario: Jordan/ })).toBeVisible();
  return flow;
}

export async function toPreparation(page: Page, flow = new FlowApi(), client: 'Jordan' | 'Alex' = 'Jordan') {
  await toLibrary(page, flow);
  await page.getByRole('button', { name: new RegExp(`View scenario: ${client}`) }).click();
  await expectScreen(page, `Prepare to meet ${client}`);
  await expect(page.getByRole('button', { name: 'Start in text' })).toBeEnabled();
  return flow;
}

export async function toSession(page: Page, flow = new FlowApi(), client: 'Jordan' | 'Alex' = 'Jordan') {
  await toPreparation(page, flow, client);
  await page.getByRole('button', { name: 'Start in text' }).click();
  await expect(composer(page)).toBeVisible();
  return flow;
}

export async function sendTurn(page: Page, text: string) {
  await composer(page).fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
}

export async function toSessionAfterTurn(page: Page, flow = new FlowApi(), client: 'Jordan' | 'Alex' = 'Jordan') {
  await toSession(page, flow, client);
  await sendTurn(page, 'What brings you in today?');
  await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
  return flow;
}

export const endButton = (page: Page) => page.getByRole('button', { name: 'End session', exact: true });

export async function toEndDialog(page: Page, flow = new FlowApi()) {
  await toSessionAfterTurn(page, flow);
  await endButton(page).click();
  await expect(page.getByRole('dialog', { name: 'End this session?' })).toBeVisible();
  return flow;
}

export async function confirmEnd(page: Page) {
  await page.getByRole('dialog', { name: 'End this session?' }).getByRole('button', { name: 'End session' }).click();
}

export async function toReport(page: Page, flow = new FlowApi()) {
  await toEndDialog(page, flow);
  await confirmEnd(page);
  await expectScreen(page, 'Your feedback report');
  return flow;
}

export async function toHistory(page: Page, populated: boolean, flow = new FlowApi()) {
  flow.scores = () => ok(historyWith(populated));
  await toLibrary(page, flow);
  await section(page, 'Score history').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your practice over time' })).toBeVisible();
  await expect(page.getByText('Loading your scores…')).toHaveCount(0);
  return flow;
}

export async function toAccount(page: Page, flow = new FlowApi()) {
  await toLibrary(page, flow);
  await section(page, 'Account').click();
  await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible();
  return flow;
}

// A browser with no way to capture or play audio: the build's voice adapter is none (#43 S7).
export async function withoutAudio(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true });
    Object.defineProperty(window, 'AudioContext', { value: undefined, configurable: true });
    Object.defineProperty(window, 'webkitAudioContext', { value: undefined, configurable: true });
  });
}

// A browser that refuses the microphone, as a student who blocked it would (NotAllowedError).
export async function micDenied(page: Page) {
  await page.addInitScript(() => {
    const deny = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'));
    if (navigator.mediaDevices) Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: deny, configurable: true });
    const query = navigator.permissions?.query?.bind(navigator.permissions);
    if (query)
      Object.defineProperty(navigator.permissions, 'query', {
        value: (d: { name: string }) => (d.name === 'microphone' ? Promise.resolve({ state: 'denied' }) : query(d as PermissionDescriptor)),
        configurable: true,
      });
  });
}

// A voice conversation that is listening, with the stand-in microphone.
export async function toVoiceSession(page: Page, flow = new FlowApi()) {
  await installMicrophone(page);
  await toPreparation(page, flow);
  await page.getByRole('button', { name: 'Start voice practice' }).click();
  await page.getByRole('button', { name: 'Begin session' }).click({ timeout: 15_000 });
  await expect(page.getByTestId('voice-pill')).toHaveText('Listening to you', { timeout: 15_000 });
  return flow;
}

export type StateName =
  | 'sign-in'
  | 'sign-in-failed'
  | 'sign-in-google-unreachable'
  | 'access-missing'
  | 'access-pending'
  | 'access-denied'
  | 'access-error'
  | 'library'
  | 'library-error'
  | 'preparation-routine'
  | 'preparation-resistant'
  | 'preparation-offline'
  | 'voice-mic-denied'
  | 'voice-unavailable'
  | 'voice-active'
  | 'voice-reply-as-text'
  | 'voice-interrupted'
  | 'session-active'
  | 'session-conduct-warning'
  | 'session-conduct-ended'
  | 'session-turn-failed'
  | 'session-offline'
  | 'session-end-dialog'
  | 'session-end-failed'
  | 'session-time-up'
  | 'session-waiting'
  | 'report'
  | 'report-grading-failed'
  | 'report-leave-dialog'
  | 'history-empty'
  | 'history-populated'
  | 'account'
  | 'account-delete-dialog';

export const STATES: StateName[] = [
  'sign-in', 'sign-in-failed', 'sign-in-google-unreachable',
  'access-missing', 'access-pending', 'access-denied', 'access-error',
  'library', 'library-error',
  'preparation-routine', 'preparation-resistant', 'preparation-offline',
  'voice-mic-denied', 'voice-unavailable', 'voice-active', 'voice-reply-as-text', 'voice-interrupted',
  'session-active', 'session-conduct-warning', 'session-conduct-ended', 'session-turn-failed', 'session-offline',
  'session-end-dialog', 'session-end-failed', 'session-time-up', 'session-waiting',
  'report', 'report-grading-failed', 'report-leave-dialog',
  'history-empty', 'history-populated',
  'account', 'account-delete-dialog',
];

const accessTitles = { missing: 'Request access', pending: 'Waiting for approval', denied: 'Access not granted' } as const;

// Brings the page to `state`. Returns the flow so a caller can inspect the mocked calls.
export async function reach(page: Page, state: StateName): Promise<FlowApi> {
  const flow = new FlowApi();
  switch (state) {
    case 'sign-in':
      await openSignIn(page, flow);
      await page.getByRole('button', { name: STUB }).waitFor();
      return flow;
    case 'sign-in-failed':
      flow.api.authReply = { status: 500, body: { detail: 'unavailable' } };
      await signInAs(page, flow);
      await expect(page.getByText("We couldn't sign you in.")).toBeVisible();
      return flow;
    case 'sign-in-google-unreachable':
      flow.api.googleReachable = false;
      await openSignIn(page, flow);
      await expect(page.getByText(/We couldn't reach Google sign-in\.|Google sign-in isn't available right now\./)).toBeVisible({ timeout: 20_000 });
      return flow;
    case 'access-missing':
    case 'access-pending':
    case 'access-denied': {
      const value = state.replace('access-', '') as keyof typeof accessTitles;
      flow.api.setAccess('a', value);
      await signInAs(page, flow);
      await expectScreen(page, accessTitles[value]);
      return flow;
    }
    case 'access-error':
      flow.api.setAccess('a', outage);
      await signInAs(page, flow);
      await expectScreen(page, "We couldn't check your access");
      return flow;
    case 'library':
      return toLibrary(page, flow);
    case 'library-error':
      flow.scenarios = () => outage;
      await signInAs(page, flow);
      await expect(page.getByText("We couldn't load the scenarios.")).toBeVisible();
      return flow;
    case 'preparation-routine':
      return toPreparation(page, flow, 'Jordan');
    case 'preparation-resistant':
      return toPreparation(page, flow, 'Alex');
    case 'preparation-offline':
      await toPreparation(page, flow);
      await page.context().setOffline(true);
      await expect(page.getByText("You're offline.").filter({ visible: true }).first()).toBeVisible();
      return flow;
    case 'voice-mic-denied':
      await micDenied(page);
      await toPreparation(page, flow);
      await page.getByRole('button', { name: 'Start voice practice' }).click();
      await expect(page.getByText('Microphone access is off.')).toBeVisible({ timeout: 15_000 });
      return flow;
    case 'voice-unavailable':
      await withoutAudio(page);
      await toPreparation(page, flow);
      await page.getByRole('button', { name: 'Start voice practice' }).click();
      await expectScreen(page, "Voice practice isn't available yet.");
      return flow;
    case 'voice-active':
      return toVoiceSession(page, flow);
    case 'voice-reply-as-text':
      await toVoiceSession(page, flow);
      await speak(page);
      await expect(page.getByTestId('voice-reply')).toContainText(REPLY, { timeout: 15_000 });
      return flow;
    case 'voice-interrupted':
      await toVoiceSession(page, flow);
      await page.evaluate(() => ((window as unknown as { __qa: { mic: string } }).__qa.mic = 'fail'));
      await speak(page);
      await expect(page.getByRole('button', { name: 'Retry voice' })).toBeVisible({ timeout: 15_000 });
      return flow;
    case 'session-active':
      return toSessionAfterTurn(page, flow);
    case 'session-conduct-warning':
      await toSessionAfterTurn(page, flow);
      await sendTurn(page, `${DEMEANING}.`);
      await expect(page.getByTestId('conduct-warning')).toBeVisible();
      await expect(page.getByText(REPLY, { exact: true })).toHaveCount(2);
      return flow;
    case 'session-conduct-ended': {
      const warned = await reach(page, 'session-conduct-warning');
      await sendTurn(page, `${DEMEANING} again.`);
      await expect(page.getByTestId('conduct-ended')).toBeVisible();
      return warned;
    }
    case 'session-turn-failed':
      await toSessionAfterTurn(page, flow);
      flow.turnOverride = { status: 503, body: { detail: 'unavailable' } };
      await sendTurn(page, 'How has sleep been?');
      await expect(page.getByText("Your message wasn't sent.")).toBeVisible();
      return flow;
    case 'session-offline':
      await toSessionAfterTurn(page, flow);
      await page.context().setOffline(true);
      await expect(page.getByText("You're offline.").filter({ visible: true }).first()).toBeVisible();
      return flow;
    case 'session-end-dialog':
      return toEndDialog(page, flow);
    case 'session-end-failed':
      flow.end = { status: 503, body: { detail: 'unavailable' } };
      await toEndDialog(page, flow);
      await confirmEnd(page);
      await expect(page.getByText("We couldn't end the session.")).toBeVisible();
      return flow;
    case 'session-time-up':
      flow.start = started(3_000);
      flow.end = unscored('grading_unavailable', 'time_limit');
      await toSession(page, flow);
      await expect(page.getByRole('heading', { name: "Time's up" })).toBeVisible({ timeout: 20_000 });
      return flow;
    case 'session-waiting':
      flow.endHeld = true;
      await toEndDialog(page, flow);
      await confirmEnd(page);
      await expectScreen(page, 'A moment for reflection.');
      return flow;
    case 'report':
      return toReport(page, flow);
    case 'report-grading-failed':
      flow.end = unscored('grading_failed');
      await toEndDialog(page, flow);
      await confirmEnd(page);
      await expect(page).toHaveURL(/\/library\/report$/);
      await expect(screenTitle(page, /.+/)).toBeVisible();
      return flow;
    case 'report-leave-dialog':
      await toReport(page, flow);
      await page.getByRole('button', { name: 'Leave report' }).click();
      await expect(page.getByRole('dialog', { name: 'Leave this report?' })).toBeVisible();
      return flow;
    case 'history-empty':
      return toHistory(page, false, flow);
    case 'history-populated':
      return toHistory(page, true, flow);
    case 'account':
      return toAccount(page, flow);
    case 'account-delete-dialog':
      await toAccount(page, flow);
      await page.getByRole('button', { name: 'Delete account' }).click();
      await expect(page.getByRole('dialog', { name: 'Delete your account?' })).toBeVisible();
      return flow;
  }
}

// Dialog and modal fades settle before a scan or capture.
export async function settle(page: Page) {
  await page.mouse.move(0, 0);
  await page.waitForTimeout(400);
}
