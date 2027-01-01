import { expect, test, type Page } from '@playwright/test';
import { openSignIn, signIn, type Reply } from './support/api';
import { composer, endButton, endDialog, goInApp, REPLY, send, SessionApi } from './support/session';

// #252, the cases the policy review and QA found: the microphone is on only while a voice conversation
// is held. Real Chromium with a synthetic microphone (a tone the test switches on) and mocked services.
test.use({ launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] } });

type Mic = { tracks: MediaStreamTrack[]; contextFails: boolean; speak(on: boolean): void };
type WithMic = { mic: Mic };
const tracks = (page: Page) =>
  page.evaluate(() => (window as unknown as WithMic).mic.tracks.map((track) => `${track.readyState}${track.enabled ? '' : ' muted'}`));
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const pill = (page: Page) => page.getByTestId('voice-pill');
const listening = (page: Page) => expect(pill(page)).toHaveText(/listening/i, { timeout: 9000 });

async function openCheck(page: Page, { start, turn, contextFails = false }: { start?: Reply; turn?: Reply; contextFails?: boolean } = {}) {
  await page.addInitScript((fails) => {
    const Real = window.AudioContext;
    let gain: GainNode | undefined;
    const mic: Mic = {
      tracks: [],
      contextFails: fails,
      speak: (on) => {
        if (gain) gain.gain.value = on ? 0.4 : 0;
      },
    };
    (window as unknown as WithMic).mic = mic;
    window.AudioContext = class extends Real {
      constructor(options?: AudioContextOptions) {
        if (mic.contextFails) throw new DOMException('synthetic', 'NotSupportedError');
        super(options);
      }
    };
    navigator.permissions.query = async () => ({ state: 'prompt' }) as PermissionStatus;
    navigator.mediaDevices.getUserMedia = async () => {
      const context = new Real();
      const tone = context.createOscillator();
      const destination = context.createMediaStreamDestination();
      gain = context.createGain();
      gain.gain.value = 0;
      tone.connect(gain).connect(destination);
      tone.start();
      mic.tracks.push(...destination.stream.getTracks());
      return destination.stream;
    };
  }, contextFails);
  const session = new SessionApi();
  const inner = session.api.protectedRoute.a!;
  const heard: string[] = [];
  session.api.protectedRoute.a = (async () => {
    const call = session.api.calls[session.api.calls.length - 1];
    if (call.path === '/v1/sessions' && start) return start;
    if (call.path !== '/v1/sessions/voice-turns') return inner();
    heard.push(JSON.parse(call.body!).state);
    const audio = Buffer.alloc(48 * 2500).toString('base64');
    return turn ?? { status: 200, body: { heard: 'Heard.', reply: 'Spoken.', state: `voice-${heard.length}`, remaining_ms: 500_000, conduct: 'none', audio } };
  }) as never;
  await session.api.install(page);
  await openSignIn(page);
  await signIn(page, 'a');
  await expect(page.getByRole('heading', { level: 1, name: 'What would you like to practice?' })).toBeVisible();
  await goInApp(page, '/library/preparation?scenario=routine_intake');
  await button(page, 'Start voice practice').click();
  return heard;
}

// Speaks for long enough to count as a turn, then stays quiet.
async function say(page: Page) {
  for (const on of [true, false]) {
    await page.evaluate((value) => (window as unknown as WithMic).mic.speak(value), on);
    if (on) await page.waitForTimeout(900);
  }
}

async function textWorks(page: Page) {
  await expect(composer(page)).toBeVisible();
  await send(page, 'Typed question');
  await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
}

test('the microphone is off behind the lost card', async ({ page }) => {
  await openCheck(page, { turn: { status: 503, body: { detail: 'persona_unavailable' } } });
  await button(page, 'Begin session').click();
  await listening(page);
  expect(await tracks(page)).toEqual(['live']);
  await say(page);
  await expect(button(page, 'Start a new text session')).toBeVisible({ timeout: 9000 });
  await expect.poll(() => tracks(page)).toEqual(['ended']);
});

test('the microphone is off at the message limit', async ({ page }) => {
  await openCheck(page, { turn: { status: 409, body: { detail: 'turn_limit_reached' } } });
  await button(page, 'Begin session').click();
  await listening(page);
  expect(await tracks(page)).toEqual(['live']);
  await say(page);
  await expect(button(page, 'Mute microphone')).toHaveCount(0, { timeout: 9000 });
  await expect.poll(() => tracks(page)).toEqual(['ended']);
  await button(page, 'Use text instead').click();
  expect(await tracks(page)).toEqual(['ended']);
});

test('the microphone is off when the session could not start', async ({ page }) => {
  await openCheck(page, { start: { status: 500, body: { detail: 'synthetic_failure' } } });
  await expect(button(page, 'Begin session')).toBeEnabled();
  expect(await tracks(page)).toEqual(['live']);
  await button(page, 'Begin session').click();
  await expect(page.getByRole('heading', { name: "We couldn't start your session." })).toBeVisible();
  await expect.poll(() => tracks(page)).toEqual(['ended']);
});

test('a microphone the page could not use is off, and stays off in text', async ({ page }) => {
  await openCheck(page, { contextFails: true });
  await expect(page.getByRole('heading', { name: "We couldn't use your microphone." })).toBeVisible();
  expect(await tracks(page)).toEqual(['ended']);
  await button(page, 'Continue in text').click();
  await textWorks(page);
  expect(await tracks(page)).toEqual(['ended']);
});

test('a switch to text as listening begins leaves the microphone off', async ({ page }) => {
  const heard = await openCheck(page);
  await button(page, 'Begin session').click();
  await listening(page);
  await say(page);
  await expect(pill(page)).toHaveText(/speaking/i, { timeout: 9000 });
  // Presses the button the moment the pill says it is listening again, before the listen starts.
  await page.evaluate(() => {
    const words = document.querySelector('[data-testid="voice-pill"]')!;
    const useText = [...document.querySelectorAll<HTMLElement>('[role="button"], button')].find((element) => element.textContent === 'Use text instead')!;
    new MutationObserver((_, observer) => {
      if (!/listening/i.test(words.textContent ?? '')) return;
      observer.disconnect();
      useText.click();
    }).observe(words, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  await textWorks(page);
  const after = await tracks(page);
  expect(after.filter((state) => state.startsWith('live'))).toEqual([]);
  expect(heard).toHaveLength(1);
});

test('a new voice session hears the student after one that ended muted', async ({ page }) => {
  const heard = await openCheck(page);
  await button(page, 'Begin session').click();
  await listening(page);
  await button(page, 'Mute microphone').click();
  await button(page, 'Use text instead').click();
  await textWorks(page);
  await endButton(page).click();
  await endDialog(page).getByRole('button', { name: 'End session' }).click();
  await button(page, 'Practice this scenario again').click();
  await button(page, 'Start voice practice').click();
  await button(page, 'Begin session').click();
  await listening(page);
  await expect(button(page, 'Mute microphone')).toBeVisible();
  await say(page);
  await expect.poll(() => heard.length, { timeout: 9000 }).toBe(1);
});
