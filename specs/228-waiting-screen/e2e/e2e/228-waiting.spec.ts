import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { openSignIn, signIn, type Reply } from './support/api';
import { beat, caption } from './support/pr-demo';
import { composer, endButton, endDialog, goInApp, graded, liveNarrativeReport, REPLY, send, SessionApi, SHOTS, startTextSession } from './support/session';

// #228 in real Chromium: the waiting screen while a session is graded, the browser's question before a
// reload, and the conversation coming back after a failed end. Also the PR demo: captions are no-ops
// unless PR_DEMO=1. The account, conversation and report are synthetic, and the services are mocked.
mkdirSync(SHOTS, { recursive: true });

const W6 = 'A moment for reflection.';
const W7 = 'Your conversation is being reviewed against the six fixed categories. This can take a minute or two. Keep this page open.';

// Each end waits until the test answers it.
function heldEnds() {
  const session = new SessionApi();
  const answer = session.api.protectedRoute.a;
  const waiting: ((reply: Reply) => void)[] = [];
  session.api.protectedRoute.a = (call) => {
    const sent = session.api.calls[session.api.calls.length - 1];
    if (sent.path !== '/v1/sessions/end') return answer(call);
    return new Promise<Reply>((resolve) => waiting.push(resolve));
  };
  const answerEnd = async (reply: Reply) => {
    await expect.poll(() => waiting.length).toBe(1);
    waiting.pop()!(reply);
  };
  return { session, answerEnd };
}

async function confirmEnd(page: Page) {
  // By voice there are two: one in the header and one by the controls.
  await endButton(page).first().click();
  await endDialog(page).getByRole('button', { name: 'End session' }).click();
}

const title = (page: Page) => page.getByRole('heading', { level: 1, name: W6 });

async function expectWaiting(page: Page) {
  await expect(title(page)).toBeVisible();
  await expect(title(page)).toBeFocused();
  await expect(page.getByText('Session complete', { exact: true })).toBeVisible();
  await expect(page.getByText(W7, { exact: true })).toBeVisible();
  await expect(page.getByTestId('waiting-announcer')).toHaveText('Preparing your feedback.');
  await expect(page.getByRole('timer')).toHaveCount(0);
  await expect(page.getByTestId('session-body')).toBeHidden();
  await expect(page.getByRole('button')).toHaveCount(0);
}

// WCAG 2.2 AA, the project's bar (ETH-4).
async function axeViolations(page: Page) {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  return page.evaluate(async () => {
    type Axe = { run(context: unknown, options: unknown): Promise<{ violations: { id: string; nodes: { target: string[] }[] }[] }> };
    const { violations } = await (window as unknown as { axe: Axe }).axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ target }) => target.join(' ')).join(', ')}`);
  });
}

for (const [size, viewport] of [['1280', { width: 1280, height: 720 }], ['390', { width: 390, height: 844 }]] as const) {
  const tag = size === '1280' ? [] : '@not-in-demo';
  test(`AC1 · the waiting screen after End session, ${size} px`, { tag }, async ({ page }) => {
    await page.setViewportSize(viewport);
    const { session, answerEnd } = heldEnds();
    await startTextSession(page, session);
    await caption(page, 'AC1 · End session: the student now sees that the feedback is being prepared', 0);
    await send(page, 'What brings you in today?');
    await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
    await beat(page, 700);
    await confirmEnd(page);
    await expectWaiting(page);
    if (size === '1280') expect(await axeViolations(page)).toEqual([]);
    const box = (await page.getByTestId('report-pending').boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - viewport.width / 2)).toBeLessThan(10);
    expect(Math.abs(box.y + box.height / 2 - viewport.height / 2)).toBeLessThan(30);
    await page.screenshot({ path: join(SHOTS, `waiting-${size}.png`) });
    await beat(page, 2600);
    await answerEnd(graded(liveNarrativeReport()));
    await expect(page.getByRole('heading', { level: 1, name: 'Your feedback report' })).toBeFocused();
    await beat(page, 1200);
  });
}

test('AC2 · reloading or closing while it waits asks first', async ({ page }) => {
  const { session, answerEnd } = heldEnds();
  const asked: string[] = [];
  page.on('dialog', async (dialog) => {
    asked.push(dialog.type());
    await dialog.dismiss();
  });
  await startTextSession(page, session);
  await send(page, 'What brings you in today?');
  await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
  await confirmEnd(page);
  await expectWaiting(page);
  await caption(page, 'AC2 · Reload pressed: the browser asks first (its own dialog, not recorded). "Cancel" keeps waiting', 0);
  // A cancelled reload never finishes, so it is started from the page and not waited for.
  await page.evaluate(() => setTimeout(() => location.reload(), 0));
  await expect.poll(() => asked).toEqual(['beforeunload']);
  await expectWaiting(page);
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => asked).toEqual(['beforeunload', 'beforeunload']);
  expect(page.isClosed()).toBe(false);
  await beat(page, 1800);
  await answerEnd(graded(liveNarrativeReport()));
  await expect(page.getByRole('heading', { level: 1, name: 'Your feedback report' })).toBeVisible();
  await beat(page, 800);
});

test('AC3 · a failed end brings the conversation back as it was', async ({ page }) => {
  const { session, answerEnd } = heldEnds();
  await startTextSession(page, session);
  for (let turn = 1; turn <= 5; turn += 1) {
    await send(page, `Synthetic question ${turn}`);
    await expect(page.getByText(REPLY, { exact: true })).toHaveCount(turn);
  }
  await composer(page).fill('An unsent draft');
  const log = page.getByRole('log');
  await log.evaluate((element) => { element.scrollTop = 60; });
  const before = await log.evaluate((element) => ({ top: element.scrollTop, text: element.textContent }));
  expect(before.top).toBe(60);
  await confirmEnd(page);
  await expectWaiting(page);
  await caption(page, 'AC3 · The end fails: the conversation, the draft and the timer come back', 0);
  await beat(page, 1200);
  await answerEnd({ status: 500, body: { detail: 'synthetic_failure' } });
  const again = page.getByRole('button', { name: 'Try again' });
  await expect(again).toBeFocused();
  await expect(title(page)).toHaveCount(0);
  await expect(page.getByRole('timer')).toBeVisible();
  await expect(composer(page)).toHaveValue('An unsent draft');
  expect(await log.evaluate((element) => element.textContent)).toBe(before.text);
  expect.soft(await log.evaluate((element) => element.scrollTop), 'the place in the conversation').toBe(before.top);
  await page.screenshot({ path: join(SHOTS, 'end-failed.png') });
  await beat(page, 2000);
  await again.click();
  await expectWaiting(page);
  await answerEnd(graded(liveNarrativeReport()));
  await expect(page.getByRole('heading', { level: 1, name: 'Your feedback report' })).toBeVisible();
});

test('AC1 · nothing behind the waiting screen can be reached, and leaving still asks', { tag: '@not-in-demo' }, async ({ page }) => {
  const { session, answerEnd } = heldEnds();
  await startTextSession(page, session);
  await send(page, 'What brings you in today?');
  await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
  await confirmEnd(page);
  await expectWaiting(page);
  // Neither Tab nor the accessibility tree reaches the conversation.
  for (let stop = 0; stop < 4; stop += 1) {
    await page.keyboard.press('Tab');
    expect(await page.getByTestId('session-body').evaluate((body) => body.contains(document.activeElement))).toBe(false);
  }
  const cdp = await page.context().newCDPSession(page);
  const { nodes } = await cdp.send('Accessibility.getFullAXTree');
  const names = nodes.filter((node) => !node.ignored).map((node) => String(node.name?.value ?? ''));
  expect(names).toContain(W6);
  for (const hidden of [REPLY, 'Your response', 'Practice conversation', 'End session']) expect(names).not.toContain(hidden);

  await title(page).focus();
  const leave = page.getByRole('dialog', { name: 'Leave before your feedback is ready?' }); // its own words since #251
  await page.evaluate(() => history.back());
  await leave.getByRole('button', { name: 'Keep waiting' }).click();
  await expect(leave).toBeHidden();
  await expectWaiting(page);
  await answerEnd(graded(liveNarrativeReport()));
  await expect(page.getByRole('heading', { level: 1, name: 'Your feedback report' })).toBeFocused();
});

test('AC1 · the microphone is off behind the waiting screen, even one that was still opening', { tag: '@not-in-demo' }, async ({ page, context }) => {
  // A synthetic microphone that always carries a tone, and takes a second to open.
  await context.grantPermissions(['microphone']);
  await page.addInitScript(() => {
    const tracks: MediaStreamTrack[] = [];
    (window as unknown as { tracks: MediaStreamTrack[] }).tracks = tracks;
    navigator.mediaDevices.getUserMedia = async () => {
      if (tracks.length > 0) await new Promise((resolve) => setTimeout(resolve, 1000));
      const audio = new AudioContext();
      await audio.resume();
      const tone = audio.createOscillator();
      const out = audio.createMediaStreamDestination();
      tone.connect(out);
      tone.start();
      tracks.push(...out.stream.getTracks());
      return out.stream;
    };
  });
  const microphones = () => page.evaluate(() => (window as unknown as { tracks: MediaStreamTrack[] }).tracks.map((track) => track.readyState));
  const { session, answerEnd } = heldEnds();
  await session.api.install(page);
  await openSignIn(page);
  await signIn(page, 'a');
  await expect(page.getByRole('heading', { level: 1, name: 'What would you like to practice?' })).toBeVisible();
  await goInApp(page, '/library/preparation?scenario=routine_intake');
  await page.getByRole('button', { name: 'Start voice practice' }).click();
  await page.getByRole('button', { name: 'Begin session', exact: true }).click();
  await expect(page.getByTestId('voice-pill')).toBeVisible();
  await expect.poll(microphones).toEqual(['live']);
  await confirmEnd(page);
  await expectWaiting(page);
  await expect.poll(microphones).toEqual(['ended']);
  // Listening starts again after a failed end; the end is tried again before the microphone is open.
  await answerEnd({ status: 500, body: { detail: 'synthetic_failure' } });
  await page.getByRole('button', { name: 'Try again' }).click();
  await expectWaiting(page);
  await expect.poll(microphones).toEqual(['ended', 'ended']);
  expect(session.api.calls.filter((call) => call.path === '/v1/sessions/voice-turns')).toEqual([]);
  await answerEnd(graded(liveNarrativeReport()));
  await expect(page.getByRole('heading', { level: 1, name: 'Your feedback report' })).toBeVisible();
});
