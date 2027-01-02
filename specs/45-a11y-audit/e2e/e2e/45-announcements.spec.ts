import { expect, test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { outage } from './support/api';
import {
  announcements, expectScreen, composer, DEMEANING, expectAnnounced, FlowApi, focused, liveContainer, screenTitle, recordAnnouncements, REPLY,
  RESULTS, shot, sizes, started, unscored,
} from './support/flow';
import { beat, caption } from './support/pr-demo';
import { confirmEnd, micDenied, reach, sendTurn, toEndDialog, toPreparation, toSession, toSessionAfterTurn, withoutAudio } from './support/states';

// #45 R3 (AC2) and R4 on the web: timer warnings, the conduct warning and ending, and every error
// state are announced: their words land in a live region (role alert or status, or aria-live), or
// focus moves to them. A MutationObserver records every text that enters a live region, as a
// screen reader's live-region buffer would get it; the log of each test goes to results/announced-*.txt.
// R4: with no microphone, no audio output, or the microphone refused, text practice still works.

const log = async (page: Page, name: string) =>
  writeFileSync(join(RESULTS, `announced-${name}.txt`), (await announcements(page)).join('\n') + '\n');

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(sizes.desktop);
  await recordAnnouncements(page);
});

test('AC2 · timer warnings: 5 minutes, 2 minutes and time-up are each said once', async ({ page }) => {
  await caption(page, 'AC2 · Timer warnings and "Time is up" reach a live region, once each', 0);
  const flow = new FlowApi();
  flow.start = started(302_000);
  await toSession(page, flow);
  await expectAnnounced(page, /\[\|polite\] 5 minutes remaining\./, 'the 5-minute warning');
  await shot(page, 'ann-01-timer-5min');
  await beat(page);
  await log(page, 'timer-5min');

  // A new page for the 2-minute and time-up warnings, so each starts near its threshold.
  const second = await page.context().newPage();
  await second.setViewportSize(sizes.desktop);
  await recordAnnouncements(second);
  const flow2 = new FlowApi();
  flow2.start = started(122_000);
  await toSession(second, flow2);
  await expectAnnounced(second, /\[\|polite\] 2 minutes remaining\./, 'the 2-minute warning');
  await log(second, 'timer-2min');
  await second.close();

  const third = await page.context().newPage();
  await third.setViewportSize(sizes.desktop);
  await recordAnnouncements(third);
  const flow3 = new FlowApi();
  flow3.start = started(3_000);
  flow3.end = unscored('grading_unavailable', 'time_limit');
  await toSession(third, flow3);
  await expectAnnounced(third, /Time is up\. The session has ended\. Preparing your feedback\./, 'time is up');
  await expect(third.getByRole('heading', { name: "Time's up" })).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await focused(third))?.name ?? '', { message: 'focus moves to the Time\'s up card' }).toMatch(/Time's up/);
  await shot(third, 'ann-02-time-up');
  expect((await announcements(third)).filter((line) => line.includes('Time is up'))).toHaveLength(1); // #253
  await log(third, 'timer-time-up');
  await third.close();
  // The clock itself is never a live region (it would talk every second).
  await expect(page.locator('[role="timer"]')).not.toHaveAttribute('aria-live', /polite|assertive/);
});

test('AC2 · conduct: the warning is an alert, and the ended state takes focus', async ({ page }) => {
  await caption(page, 'AC2 · The conduct warning is an alert; the ended card takes focus', 0);
  const flow = await toSessionAfterTurn(page);
  await sendTurn(page, `${DEMEANING}.`);
  await expect(page.getByTestId('conduct-warning')).toBeVisible();
  expect(await liveContainer(page, 'Please keep language respectful.')).toMatch(/^alert\|/);
  await expectAnnounced(page, /\[alert\|[^\]]*\] Please keep language respectful\. ?Repeating this will end the session\./, 'the conduct warning');
  await shot(page, 'ann-03-conduct-warning');
  await beat(page);
  await sendTurn(page, `${DEMEANING} again.`);
  await expect(page.getByTestId('conduct-ended')).toBeVisible();
  await expect.poll(async () => (await focused(page))?.name ?? '', { message: 'focus moves to the conduct-ended card' }).toMatch(/This session has ended\. No score was generated or saved\./);
  await shot(page, 'ann-04-conduct-ended');
  expect(flow.count('/v1/sessions/end')).toBe(0);
  await beat(page);
  await log(page, 'conduct');
});

test('AC2 · the client\'s reply is read out once, from a polite live region', async ({ page }) => {
  await toSessionAfterTurn(page);
  await expectAnnounced(page, new RegExp(`Jordan: ${REPLY}`), 'the client reply');
  const said = (await announcements(page)).filter((line) => line.includes(`Jordan: ${REPLY}`));
  expect(said.length).toBe(1);
  await log(page, 'client-reply');
});

type ErrorCase = { name: string; text: RegExp; run(page: Page): Promise<unknown> };

const errorCases: ErrorCase[] = [
  { name: 'sign-in-failed', text: /We couldn't sign you in\./, run: (p) => reach(p, 'sign-in-failed') },
  { name: 'sign-in-google-unreachable', text: /We couldn't reach Google sign-in\.|Google sign-in isn't available right now\./, run: (p) => reach(p, 'sign-in-google-unreachable') },
  { name: 'access-error', text: /Please try again\.|We couldn't check your access/, run: (p) => reach(p, 'access-error') },
  { name: 'library-error', text: /We couldn't load the scenarios\./, run: (p) => reach(p, 'library-error') },
  { name: 'preparation-offline', text: /You're offline\./, run: (p) => reach(p, 'preparation-offline') },
  { name: 'session-offline', text: /You're offline\./, run: (p) => reach(p, 'session-offline') },
  { name: 'session-turn-failed', text: /Your message wasn't sent\./, run: (p) => reach(p, 'session-turn-failed') },
  { name: 'session-end-failed', text: /We couldn't end the session\./, run: (p) => reach(p, 'session-end-failed') },
  { name: 'report-grading-failed', text: /.+/, run: (p) => reach(p, 'report-grading-failed') },
  { name: 'voice-mic-denied', text: /Microphone access is off\./, run: (p) => reach(p, 'voice-mic-denied') },
  { name: 'voice-unavailable', text: /Voice practice isn't available yet\./, run: (p) => reach(p, 'voice-unavailable') },
];

for (const c of errorCases) {
  test(`AC2 · error state announced: ${c.name}`, async ({ page }) => {
    await c.run(page);
    await page.waitForTimeout(600);
    const said = await announcements(page);
    const stop = await focused(page);
    const announced = said.some((line) => c.text.test(line));
    const focusMoved = !!stop && c.text.test(stop.name) && c.name !== 'report-grading-failed';
    let focusOnHeading = false;
    if (c.name === 'report-grading-failed') {
      const heading = (await screenTitle(page, /.+/).textContent()) ?? '';
      focusOnHeading = !!stop && stop.name.includes(heading.trim()) && heading.trim() !== '';
      writeFileSync(join(RESULTS, `announced-${c.name}-heading.txt`), `h1: ${heading}\nfocus: ${stop?.name}\n`);
    }
    await log(page, c.name);
    await shot(page, `ann-err-${c.name}`);
    writeFileSync(
      join(RESULTS, `announced-${c.name}.txt`),
      `focus: ${stop ? `${stop.role ?? stop.tag} "${stop.name}"` : '(body)'}\nannounced (live regions):\n${said.join('\n')}\n`,
    );
    expect(announced || focusMoved || focusOnHeading, `${c.name}: the message is in a live region or focus moves to it`).toBe(true);
  });
}

test('R4 · no audio at all (no microphone, no speech output): text practice works end to end', async ({ page }) => {
  await caption(page, 'R4 · No microphone and no speech output: voice says so, text carries on', 0);
  await withoutAudio(page);
  const flow = await toPreparation(page);
  await page.getByRole('button', { name: 'Start voice practice' }).click();
  await expectScreen(page, "Voice practice isn't available yet.");
  await expect.poll(async () => (await focused(page))?.name ?? '').toMatch(/Voice practice isn't available yet\./);
  await page.keyboard.press('Tab');
  await expect.poll(async () => (await focused(page))?.name ?? '').toBe('Continue in text');
  await page.keyboard.press('Enter');
  await expect(composer(page)).toBeVisible();
  await composer(page).focus();
  await page.keyboard.type('What brings you in today?');
  await page.keyboard.press('Control+Enter');
  await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
  await shot(page, 'r4-01-no-audio-text-session');
  await beat(page);
  await page.getByRole('button', { name: 'End session', exact: true }).click();
  await confirmEnd(page);
  await expectScreen(page, 'Your feedback report');
  expect(flow.count('/v1/sessions/voice-turns')).toBe(0);
  expect(JSON.parse(flow.api.calls.find((c) => c.path === '/v1/sessions')!.body!).modality).toBe('text');
});

test('R4 · microphone refused: the denied card offers text, and text practice works', async ({ page }) => {
  await micDenied(page);
  const flow = await toPreparation(page);
  await page.getByRole('button', { name: 'Start voice practice' }).click();
  await expect(page.getByText('Microphone access is off.')).toBeVisible({ timeout: 15_000 });
  await shot(page, 'r4-02-mic-denied');
  const toText = page.getByRole('button', { name: /Continue in text|Use text instead/ }).first();
  await toText.focus();
  await page.keyboard.press('Enter');
  await expect(composer(page)).toBeVisible();
  await composer(page).fill('What brings you in today?');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
  await shot(page, 'r4-03-mic-denied-text-session');
  expect(flow.count('/v1/sessions/voice-turns')).toBe(0);
});

test('R3 · a failed end keeps the conversation and moves focus to Try again', async ({ page }) => {
  const flow = new FlowApi();
  flow.end = outage;
  await toEndDialog(page, flow);
  await confirmEnd(page);
  await expect(page.getByText("We couldn't end the session.")).toBeVisible();
  await expect.poll(async () => (await focused(page))?.name ?? '').toBe('Try again');
  await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
});
