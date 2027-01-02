import { expect, test, type Page } from '@playwright/test';
import type { Reply } from './support/api';
import { FlowApi, REPLY, speak, started } from './support/flow';
import { beat, caption } from './support/pr-demo';
import { toVoiceSession } from './support/states';

// #255: a spoken reply without audio is shown as text, but never once the time is up: not for a moment
// before the waiting screen, and not if the end then fails. Services are mocked, data synthetic.

const failedEnd: Reply = { status: 503, body: { detail: 'unavailable' } };
const answered = (remainingMs: number): Reply => ({
  status: 200,
  body: { heard: 'What brings you in today?', reply: REPLY, state: 'synthetic-state-1', remaining_ms: remainingMs, conduct: 'none', audio: null },
});

// Notes every time the reply's words are put on the page, however briefly.
async function watchForReply(page: Page) {
  await page.addInitScript((reply) => {
    const seen: string[] = [];
    (window as unknown as { __seen: string[] }).__seen = seen;
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.type === 'characterData' ? [record.target] : Array.from(record.addedNodes))
          if (node.textContent?.includes(reply)) seen.push(reply);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  }, REPLY);
}
const timesSeen = (page: Page) => page.evaluate(() => (window as unknown as { __seen: string[] }).__seen.length);

// Holds the spoken turn until the returned function answers it.
function holdVoiceTurn(flow: FlowApi) {
  const serve = flow.api.protectedRoute.a;
  let give: (reply: Reply) => void = () => undefined;
  flow.api.protectedRoute.a = (call) =>
    call?.path === '/v1/sessions/voice-turns' ? new Promise<Reply>((resolve) => (give = resolve)) : serve(call);
  return (reply: Reply) => give(reply);
}

test('AC1 · A reply that lands after the time is up never appears, even when the end fails', async ({ page }) => {
  await caption(page, 'AC1 · The reply lands after the time is up, then the end fails: it never appears', 0);
  await watchForReply(page);
  const flow = new FlowApi();
  flow.start = started(9_000);
  flow.end = failedEnd;
  const answer = holdVoiceTurn(flow);
  await toVoiceSession(page, flow);
  await speak(page);
  await expect(page.getByTestId('voice-pill')).toHaveText('Jordan is replying…', { timeout: 8_000 });
  await expect(page.getByText("Time's up. You can't send more messages.")).toBeVisible({ timeout: 15_000 });
  await beat(page, 1000);
  answer(answered(100));
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByText(REPLY)).toHaveCount(0);
  expect(await timesSeen(page)).toBe(0);
  await beat(page, 1800);
});

test('AC2 · A reply without audio that lands in time still shows as text', async ({ page }) => {
  await caption(page, 'AC2 · The reply lands in time without audio: it shows as text', 0);
  await watchForReply(page);
  const flow = new FlowApi();
  const answer = holdVoiceTurn(flow);
  await toVoiceSession(page, flow);
  await speak(page);
  await expect(page.getByTestId('voice-pill')).toHaveText('Jordan is replying…', { timeout: 8_000 });
  await beat(page, 800);
  answer(answered(500_000));
  await expect(page.getByTestId('voice-reply').getByText(REPLY)).toBeVisible();
  expect(await timesSeen(page)).toBeGreaterThan(0);
  await beat(page, 1800);
});

// The worst moment: the reply lands as soon as the page says the time is up, before anything else runs.
test('AC1 · A reply that lands as the time runs out never appears either', async ({ page }) => {
  await watchForReply(page);
  await page.addInitScript(
    ({ body, timeUp }) => {
      const real = window.fetch;
      let land: (() => void) | undefined;
      window.fetch = (input, init) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        if (!url.endsWith('/v1/sessions/voice-turns')) return real.call(window, input, init);
        return new Promise<Response>((resolve) => {
          land = () => resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }));
        });
      };
      new MutationObserver(() => {
        if (!document.body?.textContent?.includes(timeUp)) return;
        land?.();
        land = undefined;
      }).observe(document, { subtree: true, childList: true, characterData: true });
    },
    { body: answered(200).body, timeUp: "You can't send more messages." },
  );
  const flow = new FlowApi();
  flow.start = started(5_500);
  flow.end = failedEnd;
  await toVoiceSession(page, flow);
  await speak(page);
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(500);
  expect(await timesSeen(page)).toBe(0);
  // The turn did land: the end carries the state that came with it.
  const ends = flow.api.calls.filter((call) => call.path === '/v1/sessions/end').map((call) => JSON.parse(call.body ?? '{}').state);
  expect(ends).toEqual(['synthetic-state-1']);
});
