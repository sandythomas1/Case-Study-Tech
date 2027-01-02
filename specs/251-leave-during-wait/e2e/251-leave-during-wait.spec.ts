import { expect, test, type Page } from '@playwright/test';
import type { Reply } from './support/api';
import { expectScreen, FlowApi, graded, liveNarrativeReport, started, unscored } from './support/flow';
import { beat, caption } from './support/pr-demo';
import { confirmEnd, endButton, toSession, toSessionAfterTurn } from './support/states';

// #251: going back while the feedback is on its way asks a question that is true at that moment.
// Services are mocked, data synthetic.

const WAITING = 'A moment for reflection.';
const during = (page: Page) => page.getByRole('dialog', { name: 'Leave this session?' });
const waiting = (page: Page) => page.getByRole('dialog', { name: 'Leave before your feedback is ready?' });
const goBack = (page: Page) => page.evaluate(() => history.back());
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

// Holds every end until the returned function answers it.
function holdEnd(flow: FlowApi) {
  const serve = flow.api.protectedRoute.a;
  let give: (reply: Reply) => void = () => undefined;
  flow.api.protectedRoute.a = (call) =>
    call?.path === '/v1/sessions/end' ? new Promise<Reply>((resolve) => (give = resolve)) : serve(call);
  return (reply: Reply) => give(reply);
}

async function toWaiting(page: Page, flow: FlowApi) {
  const answer = holdEnd(flow);
  await toSessionAfterTurn(page, flow);
  await endButton(page).click();
  await confirmEnd(page);
  await expect(heading(page, WAITING)).toBeFocused();
  return answer;
}

// Notes every time these words are put on the page from now on, however briefly.
async function watchFor(page: Page, words: string) {
  await page.evaluate((text) => {
    const seen: string[] = [];
    (window as unknown as { __seen: string[] }).__seen = seen;
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.type === 'characterData' ? [record.target] : Array.from(record.addedNodes))
          if (node.textContent?.includes(text)) seen.push(text);
    }).observe(document, { subtree: true, childList: true, characterData: true });
  }, words);
  return () => page.evaluate(() => (window as unknown as { __seen: string[] }).__seen.length);
}

test('AC1, AC2 · Going back during the wait asks the right question; staying returns to the heading @demo', async ({ page }) => {
  await caption(page, 'AC1, AC2 · Back during the wait: its own question. Keep waiting returns to the heading', 0);
  const answer = await toWaiting(page, new FlowApi());
  await beat(page, 800);
  await goBack(page);
  await expect(waiting(page)).toBeVisible();
  await expect(waiting(page)).toContainText("If you leave now, you won't see the feedback for this session.");
  await expect(waiting(page).getByRole('button', { name: 'Keep waiting' })).toBeFocused();
  await expect(during(page)).toHaveCount(0);
  await beat(page, 2000);
  await page.keyboard.press('Enter');
  await expect(waiting(page)).toBeHidden();
  await expect(heading(page, WAITING)).toBeFocused();
  await beat(page, 800);
  // Escape stays too.
  await goBack(page);
  await expect(waiting(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(waiting(page)).toBeHidden();
  await expect(heading(page, WAITING)).toBeFocused();
  answer(graded(liveNarrativeReport()));
  await expectScreen(page, 'Your feedback report');
  await beat(page, 1000);
});

test('AC3 · Leaving during the wait leaves, and the late report is dropped @demo', async ({ page }) => {
  await caption(page, 'AC3 · Leave during the wait: back to the preparation, and the report never opens', 0);
  const answer = await toWaiting(page, new FlowApi());
  await goBack(page);
  await beat(page, 800);
  await waiting(page).getByRole('button', { name: 'Leave' }).click();
  await expect(heading(page, 'Prepare to meet Jordan')).toBeVisible();
  answer(graded(liveNarrativeReport()));
  await page.waitForTimeout(600);
  await expect(heading(page, 'Prepare to meet Jordan')).toBeVisible();
  await beat(page, 1000);
});

test('AC1 · The question during the conversation keeps its words, and changes when the time runs out @demo', async ({ page }) => {
  await caption(page, 'AC1 · Back during the conversation: the same question as before. It changes when the time runs out', 0);
  const flow = new FlowApi();
  flow.start = started(7_000);
  const answer = holdEnd(flow);
  await toSession(page, flow);
  await goBack(page);
  await expect(during(page)).toBeVisible();
  await expect(during(page)).toContainText("Your conversation will be cleared and won't be scored.");
  await expect(during(page).getByRole('button', { name: 'Keep practicing' })).toBeFocused();
  await expect(waiting(page)).toBeVisible({ timeout: 15_000 });
  await expect(during(page)).toHaveCount(0);
  await beat(page, 1500);
  // A failed end brings the conversation, and its question, back.
  answer({ status: 503, body: { detail: 'unavailable' } });
  await expect(during(page)).toBeVisible();
  await during(page).getByRole('button', { name: 'Keep practicing' }).click();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeFocused();
});

for (const [ends, reply, arrives] of [
  ['without a score', unscored('grading_unavailable'), undefined],
  ['with a report', graded(liveNarrativeReport()), 'Your feedback report'],
] as const)
  test(`AC1 · An open question closes when the session ends ${ends}`, async ({ page }) => {
    const answer = await toWaiting(page, new FlowApi());
    await goBack(page);
    await expect(waiting(page)).toBeVisible();
    const timesSeen = await watchFor(page, 'Keep practicing');
    answer(reply);
    await expect(waiting(page)).toBeHidden();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    if (arrives) await expect(heading(page, arrives)).toBeFocused();
    else await expect(page.locator(':focus')).toHaveRole('heading');
    await page.waitForTimeout(500);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await timesSeen()).toBe(0);
  });
