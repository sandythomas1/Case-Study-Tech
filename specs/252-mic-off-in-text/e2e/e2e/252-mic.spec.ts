import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openSignIn, signIn } from './support/api';
import { beat, caption } from './support/pr-demo';
import { composer, goInApp, REPLY, send, SessionApi, SHOTS } from './support/session';

// #252 in real Chromium: no microphone stays on after a student moves from the voice check to text.
// Also the PR demo: captions are no-ops unless PR_DEMO=1. Everything is synthetic: the microphone, the
// account and the conversation.
mkdirSync(SHOTS, { recursive: true });

type Mic = { tracks: MediaStreamTrack[]; grant(): void; asked: number };
const tracks = (page: Page) => page.evaluate(() => (window as unknown as { mic: Mic }).mic.tracks.map((track) => track.readyState));

// The browser has not been asked for the microphone yet, so the voice check asks. `held`: it keeps
// asking until the test grants it.
async function openCheck(page: Page, held: boolean) {
  await page.addInitScript((wait) => {
    const mic: Mic = { tracks: [], grant: () => undefined, asked: 0 };
    (window as unknown as { mic: Mic }).mic = mic;
    navigator.permissions.query = async () => ({ state: 'prompt' }) as PermissionStatus;
    navigator.mediaDevices.getUserMedia = async () => {
      mic.asked += 1;
      if (wait) await new Promise<void>((resolve) => (mic.grant = resolve));
      const { stream } = new AudioContext().createMediaStreamDestination();
      mic.tracks.push(...stream.getTracks());
      return stream;
    };
  }, held);
  const session = new SessionApi();
  await session.api.install(page);
  await openSignIn(page);
  await signIn(page, 'a');
  await expect(page.getByRole('heading', { level: 1, name: 'What would you like to practice?' })).toBeVisible();
  await goInApp(page, '/library/preparation?scenario=routine_intake');
  await page.getByRole('button', { name: 'Start voice practice' }).click();
}

const useText = (page: Page) => page.getByRole('button', { name: 'Use text instead' });

test('AC1 · the microphone is off after a passed voice check and "Use text instead"', async ({ page }) => {
  await openCheck(page, false);
  await expect(page.getByRole('button', { name: 'Begin session', exact: true })).toBeEnabled();
  expect(await tracks(page)).toEqual(['live']);
  await caption(page, 'AC1 · Voice check passed. Microphone: live', 1600);
  await useText(page).click();
  await expect(composer(page)).toBeVisible();
  await expect.poll(() => tracks(page)).toEqual(['ended']);
  await caption(page, 'AC1 · "Use text instead". Microphone: off', 1600);
  await send(page, 'What brings you in today?');
  await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
  expect(await tracks(page)).toEqual(['ended']);
  await page.screenshot({ path: join(SHOTS, 'text-after-check.png') });
  await beat(page, 1200);
});

test('AC2 · a microphone granted after the switch is turned off at once', async ({ page }) => {
  await openCheck(page, true);
  await expect.poll(() => page.evaluate(() => (window as unknown as { mic: Mic }).mic.asked)).toBe(1);
  await caption(page, 'AC2 · The browser is still asking for the microphone', 1600);
  await useText(page).click();
  await expect(composer(page)).toBeVisible();
  await page.evaluate(() => (window as unknown as { mic: Mic }).mic.grant());
  await expect.poll(() => tracks(page)).toEqual(['ended']);
  await caption(page, 'AC2 · Granted only now, after the switch to text. Microphone: off', 2000);
});
