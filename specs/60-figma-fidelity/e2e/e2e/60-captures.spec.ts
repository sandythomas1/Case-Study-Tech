import { expect, test, type Page } from '@playwright/test';
import { join } from 'node:path';
import { API } from './support/api';
import {
  FlowApi,
  LIBRARY_TITLE,
  REPLIES,
  REPORT_TITLE,
  SHOTS,
  composer,
  confirmEnd,
  graded,
  history,
  installMicrophone,
  liveReport,
  openPreparation,
  sendAndWait,
  setMic,
  shot,
  signInTo,
  sizes,
  speak,
  startText,
  tab,
  unscored,
  type Size,
} from './support/flow';
import { ok, openSignIn } from './support/api';

// R1 / AC1 · The implementation captured for every reference state 01–29 the MVP has, at web
// 1280×800 and mobile web 390×844 and 412×915, named impl-<size>-NN-<state>.png beside the reference
// captures in docs/design/figma-reference/captures. Crisis states 05, 06 and 22 are switched off in
// the MVP (CD-6, owner #34) and the flow page (30) is a prototype tool, so neither is captured.
// Every value is synthetic and every service is mocked.

const voiceStart = async (page: Page) => {
  await page.getByRole('button', { name: 'Start voice practice' }).click();
};

for (const size of Object.keys(sizes) as Size[]) {
  test.describe(size, () => {
    test.use({ viewport: sizes[size] });

    test(`01–04, 07 · welcome, sign-in failure, library, preparation, offline (${size})`, async ({ page, context }) => {
      const flow = new FlowApi();
      await flow.api.install(page);
      await page.goto('/');
      await expect(page.getByRole('button', { name: 'Continue with Google (test stub)' })).toBeVisible();
      await shot(page, '01-welcome', size);

      // 02 · the accounts service refuses the Google credential.
      await page.route(`${API}/v1/auth/google`, (route) =>
        route.request().method() === 'OPTIONS'
          ? route.fallback()
          : route.fulfill({ status: 401, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"detail":"invalid_credential"}' }),
      );
      await openSignIn(page);
      await page.getByRole('button', { name: 'Continue with Google (test stub)' }).click();
      await expect(page.getByText("We couldn't sign you in.")).toBeVisible();
      await shot(page, '02-welcome-signin-failed', size);
      await page.unroute(`${API}/v1/auth/google`);

      await page.getByRole('button', { name: 'Continue with Google (test stub)' }).click();
      await expect(page.getByRole('heading', { level: 1, name: LIBRARY_TITLE })).toBeVisible();
      await shot(page, '03-library', size);

      await openPreparation(page, 'Jordan');
      await shot(page, '04-prep-routine', size);

      await context.setOffline(true);
      await expect(page.getByText("You're offline.")).toBeVisible();
      await shot(page, '07-prep-offline', size);
      await context.setOffline(false);
    });

    test(`08–11 · voice check, microphone denied, voice session speaking and listening (${size})`, async ({ page }) => {
      await installMicrophone(page, { mic: 'denied' });
      await signInTo(page);
      await openPreparation(page);
      await voiceStart(page);
      await expect(page.getByRole('heading', { level: 1, name: 'Microphone access is off.' })).toBeVisible();
      await shot(page, '09-voice-check-mic-denied', size, false);

      await setMic(page, 'granted');
      await page.getByRole('button', { name: 'Retry microphone permission' }).click();
      await expect(page.getByText('Everything looks ready.')).toBeVisible();
      await shot(page, '08-voice-check', size, false);

      await page.getByRole('button', { name: 'Begin session' }).click();
      await expect(page.getByTestId('voice-pill')).toHaveText('Listening to you');
      await shot(page, '11-voice-session-listening', size, false);

      await speak(page);
      await expect(page.getByTestId('voice-pill')).toHaveText('Jordan is speaking', { timeout: 10_000 });
      await shot(page, '10-voice-session-speaking', size, false);
    });

    test(`12–14 · voice interrupted, conversation lost, new text session (${size})`, async ({ page }) => {
      await installMicrophone(page, { perm: 'granted' });
      const flow = await signInTo(page);
      await openPreparation(page);
      await voiceStart(page);
      await page.getByRole('button', { name: 'Begin session' }).click();
      flow.replyAudioSeconds = 0.5;
      await speak(page);
      await expect(page.getByTestId('voice-pill')).toHaveText('Listening to you', { timeout: 10_000 });
      await expect.poll(() => flow.count('/v1/sessions/voice-turns')).toBe(1);
      await setMic(page, 'fail');
      await page.getByRole('button', { name: 'Mute microphone' }).click();
      await page.getByRole('button', { name: 'Unmute microphone' }).click();
      await expect(page.getByText('Voice connection dropped. Your conversation is safe.')).toBeVisible();
      await shot(page, '12-voice-interrupted', size, false);

      await setMic(page, 'granted');
      await page.getByRole('button', { name: 'Retry voice' }).click();
      await expect(page.getByTestId('voice-pill')).toHaveText('Listening to you', { timeout: 10_000 });
      flow.voiceScript = ['lost'];
      await speak(page);
      await expect(page.getByText("This attempt can't continue and won't be scored.")).toBeVisible({ timeout: 10_000 });
      await shot(page, '13-voice-conversation-lost', size, false);

      await page.getByRole('button', { name: 'Start a new text session' }).click();
      await expect(composer(page)).toBeVisible();
      await expect(page.getByText('This is a new conversation.')).toBeVisible();
      await shot(page, '14-text-session-new-after-lost', size, false);
    });

    test(`15–16 · conduct warning and conduct ended in voice (${size})`, async ({ page }) => {
      await installMicrophone(page, { perm: 'granted' });
      const flow = await signInTo(page);
      await openPreparation(page);
      await voiceStart(page);
      await page.getByRole('button', { name: 'Begin session' }).click();
      flow.voiceScript = ['warning', 'ended'];
      await speak(page);
      await expect(page.getByTestId('conduct-warning')).toBeVisible({ timeout: 10_000 });
      await expect(page.getByTestId('voice-pill')).toHaveText('Jordan is speaking', { timeout: 10_000 });
      await shot(page, '15-voice-conduct-warning', size, false);
      await expect(page.getByTestId('voice-pill')).toHaveText('Listening to you', { timeout: 10_000 });
      await speak(page);
      await expect(page.getByTestId('conduct-ended')).toBeVisible({ timeout: 10_000 });
      await shot(page, '16-voice-conduct-ended', size, false);
    });

    test(`17–20, 23–24 · text session, grading, report, export, leave dialog (${size})`, async ({ page }) => {
      await recordExports(page);
      const flow = await signInTo(page);
      await openPreparation(page);
      await startText(page);
      await sendAndWait(page, 'What brings you in today?', REPLIES[0]);
      await sendAndWait(page, 'That sounds like a lot to carry right now.', REPLIES[1]);
      await composer(page).fill('What would help most this week?');
      await shot(page, '17-text-session', size, false);

      const release = flow.hold('/v1/sessions/end');
      await confirmEnd(page);
      // The waiting screen covers the session from End session until the report arrives (#228).
      await expect(page.getByRole('heading', { level: 1, name: 'A moment for reflection.' })).toBeVisible();
      await shot(page, '18-grading', size, false);
      release(graded(liveReport('scored-standard')));
      await expect(page.getByRole('heading', { level: 1, name: REPORT_TITLE })).toBeVisible();
      await shot(page, '20-report-standard', size);

      await page.getByTestId('report-actions').getByRole('button', { name: 'Export report to device' }).click();
      await expect.poll(async () => (await exported(page)).length).toBe(1);
      const [html] = await exported(page);
      const pdfPage = await page.context().newPage();
      await pdfPage.setViewportSize(sizes[size]);
      await pdfPage.setContent(html, { waitUntil: 'load' });
      await pdfPage.emulateMedia({ media: 'print' });
      await pdfPage.screenshot({ path: join(SHOTS, `impl-${size}-23-export.png`), fullPage: true });
      await pdfPage.close();

      await page.getByTestId('report-actions').getByRole('button', { name: 'Leave report' }).click();
      await expect(page.getByRole('dialog', { name: 'Leave this report?' })).toBeVisible();
      await shot(page, '24-leave-dialog', size, false);
    });

    test(`19, 21 · grading failed, resistant report (${size})`, async ({ page }) => {
      const flow = await signInTo(page);
      await openPreparation(page);
      await startText(page);
      await sendAndWait(page, 'What brings you in today?', REPLIES[0]);
      flow.end = graded(liveReport('pending'));
      await confirmEnd(page);
      await expect(page.getByTestId('report-pending')).toBeVisible();
      // The switch to the report shows an empty screen for a moment; wait until the card is on top.
      await page.getByTestId('report-pending').click({ trial: true });
      await shot(page, '18b-grading-pending-view', size, false);
      await page.goto('/library');
      await signInTo(page, flow, false);
      await openPreparation(page);
      await startText(page);
      await sendAndWait(page, 'What brings you in today?', REPLIES[flow.turn % REPLIES.length]);
      flow.end = unscored('grading_failed');
      await confirmEnd(page);
      await expect(page.getByRole('heading', { name: "We couldn't prepare your feedback." })).toBeVisible();
      await shot(page, '19-grading-failed', size, false);

      await page.getByRole('button', { name: 'Start a new practice' }).click();
      await expect(page.getByRole('heading', { level: 1, name: LIBRARY_TITLE })).toBeVisible();
      await openPreparation(page, 'Alex');
      await startText(page);
      await sendAndWait(page, 'What brings you in today?', REPLIES[flow.turn % REPLIES.length]);
      flow.end = graded(liveReport('scored-standard', 'resistant_client'));
      await confirmEnd(page);
      await expect(page.getByRole('heading', { level: 1, name: REPORT_TITLE })).toBeVisible();
      await shot(page, '21-report-resistant', size);
    });

    test(`25–29 · history populated and empty, account, delete dialog, deletion requested (${size})`, async ({ page }) => {
      const flow = await signInTo(page);
      await tab(page, 'Score history').click();
      await expect(page.getByRole('heading', { level: 1, name: 'Your practice over time' })).toBeVisible();
      await expect(page.getByTestId(/^history-entry-/).first()).toBeVisible();
      await shot(page, '25-history-populated', size);


      await tab(page, 'Account').click();
      await expect(page.getByRole('heading', { level: 1, name: 'Your account' })).toBeVisible();
      await shot(page, '27-account', size);
      await page.getByRole('button', { name: 'Delete account' }).click();
      await expect(page.getByRole('dialog', { name: 'Delete your account?' })).toBeVisible();
      await shot(page, '28-delete-dialog', size, false);
      await page.getByRole('dialog').getByRole('button', { name: 'Delete my account' }).click();
      await expect(page.getByRole('button', { name: 'Continue with Google (test stub)' })).toBeVisible();
      await shot(page, '29-deletion', size, false);
      expect(flow.count('/v1/account/deletion')).toBe(1);
    });

    test(`26 · history empty (${size})`, async ({ page }) => {
      const flow = new FlowApi();
      flow.scores = () => ok(history([]));
      await signInTo(page, flow);
      await tab(page, 'Score history').click();
      await expect(page.getByTestId('history-empty')).toBeVisible();
      await shot(page, '26-history-empty', size);
    });
  });
}

// The app prints the report from a hidden frame; the test keeps each page it hands that frame
// (copied from #42) without changing what the app does.
async function recordExports(page: Page) {
  await page.addInitScript(() => {
    const property = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc')!;
    Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', {
      ...property,
      set(this: HTMLIFrameElement, value: string) {
        const store = window as unknown as { __exports?: string[] };
        store.__exports = [...(store.__exports ?? []), value];
        property.set!.call(this, value);
      },
    });
  });
}

const exported = (page: Page) => page.evaluate(() => (window as unknown as { __exports?: string[] }).__exports ?? []);
