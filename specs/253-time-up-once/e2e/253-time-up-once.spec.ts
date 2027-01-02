import { expect, test, type Page } from '@playwright/test';
import type { Reply } from './support/api';
import { announcements, expectScreen, FlowApi, graded, liveNarrativeReport, recordAnnouncements, REPLY, started } from './support/flow';
import { beat, caption, DEMO } from './support/pr-demo';
import { endButton, confirmEnd, sendTurn, toSession } from './support/states';

// #253: when the practice time runs out, a screen reader on the web is told once, then that the feedback
// is on its way. The recorder keeps every change in every live region. Services are mocked, data synthetic.

const TIME_UP = 'Time is up. The session has ended.';
const PREPARING = 'Preparing your feedback.';
const failedEnd: Reply = { status: 503, body: { detail: 'unavailable' } };

const timeUps = async (page: Page) => (await announcements(page)).filter((each) => each.includes(TIME_UP));

// Holds the next call to `path` until the returned function gives its answer.
function hold(flow: FlowApi, path: string) {
  const serve = flow.api.protectedRoute.a;
  let give: (reply: Reply) => void = () => undefined;
  flow.api.protectedRoute.a = (call) => {
    if (call?.path !== path) return serve(call);
    flow.api.protectedRoute.a = serve;
    return new Promise<Reply>((resolve) => (give = resolve));
  };
  return (reply: Reply) => give(reply);
}

// For the recording only: shows the words a screen reader is given, which nothing on the page does.
async function showSpoken(page: Page) {
  if (!DEMO) return;
  await page.addInitScript(() => {
    setInterval(() => {
      const said = (window as unknown as { __said?: string[] }).__said ?? [];
      let panel = document.getElementById('__spoken__');
      if (!panel) {
        panel = document.createElement('div');
        panel.id = '__spoken__';
        panel.setAttribute('aria-hidden', 'true');
        panel.style.cssText =
          'position:fixed;right:16px;top:90px;width:360px;z-index:2147483646;background:#111827;color:#fff;font:16px/1.4 system-ui;padding:14px 16px;border-radius:10px;white-space:pre-wrap;pointer-events:none';
        document.documentElement.appendChild(panel);
      }
      panel.textContent = `Screen reader is given:\n${said.slice(-5).map((each) => `• ${each.replace(/^\[[^\]]*\] /, '')}`).join('\n') || '(nothing yet)'}`;
    }, 100);
  });
}

test.beforeEach(async ({ page }) => {
  await recordAnnouncements(page);
  await showSpoken(page);
});

test('AC1 · The time runs out during a wait that fails: said once', async ({ page }) => {
  await caption(page, 'AC1 · The time runs out while an end that fails is on its way: said once', 0);
  const flow = new FlowApi();
  flow.start = started(6_000);
  const end = hold(flow, '/v1/sessions/end');
  await toSession(page, flow);
  await endButton(page).click();
  await confirmEnd(page);
  await expect(page.getByTestId('session-waiting')).toBeVisible();
  await page.waitForTimeout(6_200);
  expect(await timeUps(page)).toEqual([]);
  // The app then ends the session itself, because the time is up, and that end fails too.
  const itsOwnEnd = hold(flow, '/v1/sessions/end');
  end(failedEnd);
  await expect.poll(async () => (await timeUps(page)).length).toBe(1);
  await expect(page.getByTestId('session-waiting')).toBeVisible();
  await beat(page, 1200);
  itsOwnEnd(failedEnd);
  const again = page.getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible();
  await beat(page, 1200);
  flow.endHeld = true;
  await again.click();
  await expect(page.getByTestId('session-waiting')).toBeVisible();
  await page.waitForTimeout(500);
  expect(await timeUps(page)).toHaveLength(1);
  await beat(page, 1200);
});

test('AC2 · The time runs out: said once, then that the feedback is on its way', async ({ page }) => {
  await caption(page, 'AC2 · The time runs out: "Time is up" is said once, then the wait', 0);
  const flow = new FlowApi();
  flow.start = started(4_000);
  const end = hold(flow, '/v1/sessions/end');
  await toSession(page, flow);
  await expect(page.getByTestId('session-waiting')).toBeVisible({ timeout: 15_000 });
  await expect.poll(async () => (await announcements(page)).join('\n')).toContain(PREPARING);
  await page.waitForTimeout(500);
  const said = await timeUps(page);
  expect(said).toHaveLength(1);
  expect(said[0]).toContain(`${TIME_UP} ${PREPARING}`);
  await beat(page, 1800);
  end(graded(liveNarrativeReport()));
  await expectScreen(page, 'Your feedback report');
  expect(await timeUps(page)).toHaveLength(1);
});

test('AC2 · A last message is on its way: said at once, and only the wait after it', async ({ page }) => {
  await caption(page, 'AC2 · A last message is on its way at the limit: said at once, and not again', 0);
  const flow = new FlowApi();
  flow.start = started(4_000);
  flow.endHeld = true;
  const turn = hold(flow, '/v1/sessions/turns');
  await toSession(page, flow);
  await sendTurn(page, 'What brings you in today?');
  await expect.poll(async () => (await timeUps(page)).length, { timeout: 15_000 }).toBe(1);
  await expect(page.getByTestId('session-waiting')).toHaveCount(0);
  await beat(page, 1200);
  turn({ status: 200, body: { reply: REPLY, state: 'synthetic-state-1', remaining_ms: 0, conduct: 'none' } });
  await expect(page.getByTestId('session-waiting')).toBeVisible();
  await expect.poll(async () => (await announcements(page)).at(-1)).toContain(PREPARING);
  await page.waitForTimeout(500);
  expect(await timeUps(page)).toHaveLength(1);
  await beat(page, 1200);
});
