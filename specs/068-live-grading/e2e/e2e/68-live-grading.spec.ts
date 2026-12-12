import { expect, test } from '@playwright/test';
import {
  REPLY,
  STRENGTH,
  SessionApi,
  composer,
  endButton,
  endDialog,
  graded,
  liveNarrativeReport,
  send,
  shot,
  sizes,
  startTextSession,
  storedAndUrl,
  talkThenEnd,
  unscored,
  type Size,
} from './support/session';

// #68 on the running deploy-style web export (R5, R7, R9, R10, AC2, AC5 client half), at 1280 and
// 390 px. The session service is mocked at the network layer; the account and every report are synthetic.
for (const size of Object.keys(sizes) as Size[]) {
  test.describe(size, () => {
    test.use({ viewport: sizes[size] });

    test(`a delivered narrative_only report opens on the report screen, in memory only (${size})`, async ({ page }) => {
      const session = new SessionApi();
      session.end = graded(liveNarrativeReport());
      await startTextSession(page, session);
      await talkThenEnd(page);
      await expect(page.getByRole('heading', { level: 1, name: 'Your feedback report' })).toBeVisible();
      await expect(page.getByText(STRENGTH, { exact: true })).toBeVisible();
      expect(new URL(page.url()).pathname).toBe('/library/report');
      expect(new URL(page.url()).search).toBe('');
      // The conversation went with the session screen; the report is in no URL or storage.
      await expect(page.getByText(REPLY, { exact: true })).toHaveCount(0);
      expect(await storedAndUrl(page)).not.toContain('client’s own words');
      expect(await storedAndUrl(page)).not.toContain("client's own words");
      expect(session.count('/v1/sessions/end')).toBe(1);
      await shot(page, 'report-delivered-narrative-only', size);
    });

    test(`a refused document shows the report screen's failure path (${size})`, async ({ page }) => {
      const session = new SessionApi();
      session.end = graded({ ...liveNarrativeReport(), contract_version: '9.0.0' });
      await startTextSession(page, session);
      await talkThenEnd(page);
      await expect(page.getByRole('heading', { name: "We couldn't show your feedback in this version of the app." })).toBeVisible();
      await expect(page.getByText(STRENGTH, { exact: true })).toHaveCount(0);
      await shot(page, 'report-refused', size);
    });

    test(`a failed grading shows the grading-failed card and a new practice (${size})`, async ({ page }) => {
      const session = new SessionApi();
      session.end = unscored('grading_failed');
      await startTextSession(page, session);
      await talkThenEnd(page);
      await expect(page.getByRole('heading', { name: "We couldn't prepare your feedback." })).toBeVisible();
      await expect(page.getByText('No score was saved.', { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Start a new practice' })).toBeVisible();
      expect(new URL(page.url()).pathname).toBe('/library/report');
      await shot(page, 'grading-failed', size);
    });

    test(`End session is disabled while a turn is sending (${size})`, async ({ page }) => {
      const session = await startTextSession(page);
      const release = session.holdTurns();
      await send(page, 'What brings you in today?');
      await expect(endButton(page)).toBeDisabled();
      await shot(page, 'end-disabled-while-sending', size);
      await endButton(page).click({ force: true });
      await expect(endDialog(page)).toHaveCount(0);
      expect(session.count('/v1/sessions/end')).toBe(0);
      release();
      await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
      await expect(endButton(page)).toBeEnabled();
    });
  });
}

test('R10: without grading configured, End keeps "feedback not available yet" on the session screen', async ({ page }) => {
  const session = new SessionApi(); // end answers unscored grading_unavailable
  await startTextSession(page, session);
  await talkThenEnd(page);
  await expect(page.getByText("Feedback reports aren't available in this version yet", { exact: false })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/library/session');
  await shot(page, 'r10-feedback-not-available', 'desktop');
});

test('probe: a double-click on the end confirmation sends one end only', async ({ page }) => {
  const session = new SessionApi();
  session.end = graded(liveNarrativeReport());
  await startTextSession(page, session);
  await send(page, 'What brings you in today?');
  await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
  await endButton(page).click();
  await endDialog(page).getByRole('button', { name: 'End session' }).dblclick();
  await expect(page.getByRole('heading', { level: 1, name: 'Your feedback report' })).toBeVisible();
  expect(session.count('/v1/sessions/end')).toBe(1);
  await expect(composer(page)).toHaveCount(0);
});
