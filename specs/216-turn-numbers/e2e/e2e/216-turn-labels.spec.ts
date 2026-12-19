import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { beat, caption } from './support/pr-demo';
import { endButton, endDialog, graded, liveNarrativeReport, send, SessionApi, SHOTS, startTextSession } from './support/session';

// #216 in real Chromium: hold a session, read the label on every message, end it, and check that the
// report quotes each message under the same label. Also the PR demo: captions are no-ops unless
// PR_DEMO=1. The account, the conversation and the report are synthetic, and the services are mocked.
mkdirSync(SHOTS, { recursive: true });

const questions = ['What brings you in today?', 'How long has that been going on?', 'It sounds like a lot to carry.'];
const answers = ['Mostly school, I guess.', 'Since the start of the term.', 'Yeah. I have not told anyone.'];
const messages = questions.flatMap((question, index) => [
  { speaker: 'student' as const, text: question },
  { speaker: 'client' as const, text: answers[index] },
]);

// The mocked client answers each message in turn, and the grader cites every message by its place in
// the whole conversation, 1 to 6, as the report contract says.
function conversationApi() {
  const session = new SessionApi();
  const answer = session.api.protectedRoute.a;
  let turn = 0;
  session.api.protectedRoute.a = async (call) => {
    const reply = await answer(call);
    const sent = session.api.calls[session.api.calls.length - 1];
    if (sent.path === '/v1/sessions/turns') reply.body = { ...(reply.body as object), reply: answers[turn++] };
    return reply;
  };
  const evidence = messages.map(({ speaker, text }, index) => ({ turn: index + 1, speaker, quote: text }));
  session.end = graded({
    ...liveNarrativeReport(),
    turn_count: messages.length,
    strengths: [{ text: 'Followed the client with open questions.', evidence }],
    next_steps: [{ text: 'Reflect a feeling before the next question.', evidence: [evidence[3], evidence[4]] }],
  });
  return session;
}

// Each message on the session screen, top to bottom: its label and its words.
const bubbles = (page: Page) =>
  page.locator('[data-testid="student-bubble"], [data-testid="client-bubble"]').evaluateAll((nodes) =>
    nodes.map((node) => [...node.children].map((child) => child.textContent ?? '')),
  );

for (const [size, viewport] of [['1280', { width: 1280, height: 720 }], ['390', { width: 390, height: 844 }]] as const) {
  const name = size === '1280' ? 'AC1 · every quote keeps its session label' : 'AC1 · every quote keeps its session label, phone size';
  test(name, { tag: size === '1280' ? [] : '@not-in-demo' }, async ({ page }) => {
    await page.setViewportSize(viewport);
    await startTextSession(page, conversationApi());
    await caption(page, 'AC1 · A synthetic session: note the turn label on each message', 900);
    for (const [index, question] of questions.entries()) {
      await send(page, question);
      await expect(page.getByText(answers[index], { exact: true })).toBeVisible();
      await beat(page, 900);
    }
    const shown = await bubbles(page);
    expect(shown.map(([, text]) => text)).toEqual(messages.map(({ text }) => text));
    await page.screenshot({ path: join(SHOTS, `session-${size}.png`), animations: 'disabled', caret: 'hide' });
    await caption(page, 'AC1 · "How long has that been going on?" is You · turn 2', 1800);

    await endButton(page).click();
    await endDialog(page).getByRole('button', { name: 'End session' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Your feedback report' })).toBeVisible();
    // Each quote is a list item inside its strength's or step's own list item, which starts with other words.
    const quotes = page.getByRole('listitem').filter({ hasText: /^(You|Jordan) · turn \d+: / });
    await quotes.first().scrollIntoViewIfNeeded();
    const expected = shown.map(([label, text]) => `${label}: "${text}"`);
    await expect(quotes).toHaveText([...expected, expected[3], expected[4]]);
    await page.screenshot({ path: join(SHOTS, `report-${size}.png`), animations: 'disabled', caret: 'hide' });
    await caption(page, 'AC1 · The report quotes it as You · turn 2 too, and so for every message', 2600);
  });
}
