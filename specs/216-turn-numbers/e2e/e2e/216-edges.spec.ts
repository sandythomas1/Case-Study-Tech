import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { liveNarrativeReport, send, SessionApi, SHOTS, startTextSession } from './support/session';

// Independent QA: a failed reply that is retried, a reply that lands after the time, and the page the
// Export button prints. Synthetic account, conversation and report; the services are mocked.
test('retry, late reply and the printed export keep the session labels', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { printed: string[] };
    w.printed = [];
    new MutationObserver((records) => {
      for (const r of records) for (const n of r.addedNodes) if (n instanceof HTMLIFrameElement && n.srcdoc) w.printed.push(n.srcdoc);
    }).observe(document, { childList: true, subtree: true });
  });
  const session = new SessionApi();
  const answer = session.api.protectedRoute.a;
  const graders: { turn: number; speaker: 'student' | 'client'; quote: string }[] = [];
  let attempt = 0;
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  session.api.protectedRoute.a = async () => {
    const call = session.api.calls[session.api.calls.length - 1];
    if (call.path !== '/v1/sessions/turns') return answer();
    attempt += 1;
    if (attempt === 2) return { status: 503, body: { detail: 'conduct_unavailable' } };
    const pair = attempt === 1 ? 1 : attempt - 1;
    if (pair === 3) await held;
    // As lifecycle.py does: a turn that succeeds adds the student's message, then the client's.
    graders.push({ turn: graders.length + 1, speaker: 'student', quote: `Question ${pair}` });
    graders.push({ turn: graders.length + 1, speaker: 'client', quote: `Answer ${pair}` });
    session.end = { status: 200, body: { outcome: 'report', ended_by: 'time_limit', report: {
      ...liveNarrativeReport(), turn_count: graders.length,
      strengths: [{ text: 'Asked open questions.', evidence: [...graders] }],
      // An odd number of citations that starts on a client message.
      next_steps: [{ text: 'Reflect a feeling.', evidence: graders.slice(1, 4) }],
    } } };
    return { status: 200, body: { reply: `Answer ${pair}`, state: `synthetic-${pair}`, remaining_ms: pair === 2 ? 4000 : 300_000, conduct: 'none' } };
  };
  const bubbles = () => page.locator('[data-testid="student-bubble"], [data-testid="client-bubble"]').evaluateAll((nodes) =>
    nodes.map((n) => [...n.children].map((c) => c.textContent ?? '')));

  await startTextSession(page, session);
  await send(page, 'Question 1');
  await expect(page.getByText('Answer 1', { exact: true })).toBeVisible();
  await send(page, 'Question 2');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Answer 2', { exact: true })).toBeVisible();
  await send(page, 'Question 3');
  await expect(page.getByText("Time's up. You can't send more messages.").first()).toBeVisible({ timeout: 20_000 });
  const shown = await bubbles();
  await page.screenshot({ path: join(SHOTS, 'qa-time-up-session.png') });
  expect(shown.map(([, text]) => text)).toEqual(['Question 1', 'Answer 1', 'Question 2', 'Answer 2', 'Question 3']);
  release();

  await expect(page.getByRole('heading', { level: 1, name: 'Your feedback report' })).toBeVisible();
  expect(attempt).toBe(4);
  const strengths = [...shown.map(([label, text]) => `${label}: "${text}"`), 'Jordan · turn 3: "Answer 3"'];
  const expected = [...strengths, ...strengths.slice(1, 4)];
  const quotes = page.getByRole('listitem').filter({ hasText: /^(You|Jordan) · turn \d+: / });
  await expect(quotes).toHaveText(expected);
  await page.screenshot({ path: join(SHOTS, 'qa-time-up-report.png'), fullPage: true });

  await page.getByTestId('report-actions').getByRole('button', { name: 'Export report to device' }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { printed: string[] }).printed.length)).toBe(1);
  const [html] = await page.evaluate(() => (window as unknown as { printed: string[] }).printed);
  const printed = await page.context().newPage();
  await printed.setContent(html);
  await expect(printed.locator('.evidence li')).toHaveText(expected);
  await printed.screenshot({ path: join(SHOTS, 'qa-export.png'), fullPage: true });
  console.log(JSON.stringify({ shown: shown.map(([l]) => l), expected, meta: await printed.getByText(/^Based on/).textContent() }));
});
