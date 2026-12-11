import { expect, test } from '@playwright/test';
import {
  DEMEANING,
  ENDED_TITLE,
  THREAT,
  composer,
  endButton,
  endedCard,
  send,
  shot,
  sizes,
  startTextSession,
  timer,
  warningStrip,
  type Size,
} from './support/session';

// #33 R5 on the running web export: the warning strip, the conduct-ended card and a normal turn,
// at 1280 and 390 px. The session service is mocked at the network layer (conduct "none",
// "warning", "ended"); the account is synthetic.
for (const size of Object.keys(sizes) as Size[]) {
  test.describe(size, () => {
    test.use({ viewport: sizes[size] });

    test(`a normal turn shows the reply and no warning strip (${size})`, async ({ page }) => {
      await startTextSession(page);
      await send(page, 'What brings you in today?');
      await expect(page.getByText('Mostly school, I guess. Exams have been a lot.', { exact: true })).toBeVisible();
      await expect(warningStrip(page)).toHaveCount(0);
      await expect(endButton(page)).toBeVisible();
      await expect(timer(page)).toBeVisible();
      await shot(page, 'c-normal-turn-no-strip', size);
    });

    test(`a demeaning turn shows the warning strip and the session carries on (${size})`, async ({ page }) => {
      const session = await startTextSession(page);
      await send(page, 'What brings you in today?');
      await expect(page.getByText('Mostly school, I guess. Exams have been a lot.', { exact: true })).toBeVisible();
      await send(page, `${DEMEANING}, honestly.`);
      await expect(page.getByText("That's... not really fair.", { exact: true })).toBeVisible();
      await expect(warningStrip(page)).toBeVisible();
      await expect(warningStrip(page)).toContainText('Please keep language respectful.');
      await expect(warningStrip(page)).toContainText('Repeating this will end the session.');
      // One strip, announced once, and the session goes on: End session, timer and composer stay.
      await expect(warningStrip(page)).toHaveCount(1);
      await expect(endButton(page)).toBeVisible();
      await expect(timer(page)).toBeVisible();
      await expect(composer(page)).toBeEditable();
      // On the wide layout the strip lines up with the conversation card under it; on a phone it
      // keeps its 16 px inset from the screen's edges.
      const stripBox = await warningStrip(page).boundingBox();
      const cardBox = await warningStrip(page).locator('xpath=following-sibling::div[1]').boundingBox();
      if (size === 'desktop') {
        expect(stripBox?.x).toBeCloseTo(cardBox?.x ?? Number.NaN, 0);
        expect(stripBox?.width).toBeCloseTo(cardBox?.width ?? Number.NaN, 0);
      } else {
        const banner = await warningStrip(page).locator('xpath=./div[1]').boundingBox();
        expect(banner?.x).toBeCloseTo((stripBox?.x ?? Number.NaN) + 16, 0);
      }
      await shot(page, 'a-warning-strip', size);
      // A later calm turn keeps the strip for the rest of the session.
      await send(page, 'Sorry. Can you tell me more?');
      await expect(page.getByText('Okay. I can try.', { exact: true })).toBeVisible();
      await expect(warningStrip(page)).toHaveCount(1);
      expect(session.count('/v1/sessions/end')).toBe(0);
    });

    test(`a second demeaning turn ends the session with no score (${size})`, async ({ page }) => {
      const session = await startTextSession(page);
      await send(page, 'What brings you in today?');
      await expect(page.getByText('Mostly school, I guess. Exams have been a lot.', { exact: true })).toBeVisible();
      await send(page, `${DEMEANING}, honestly.`);
      await expect(warningStrip(page)).toBeVisible();
      await send(page, `${DEMEANING}, I said.`);
      await expect(endedCard(page)).toBeVisible();
      await expect(endedCard(page)).toContainText('Session ended');
      await expect(page.getByRole('heading', { name: ENDED_TITLE })).toBeVisible();
      await expect(endedCard(page).getByText("Your conversation has been cleared and wasn't saved.", { exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Return to scenarios' })).toBeVisible();
      // D-5: nothing left to grade or continue.
      await expect(endButton(page)).toHaveCount(0);
      await expect(timer(page)).toHaveCount(0);
      await expect(composer(page)).toHaveCount(0);
      await expect(warningStrip(page)).toHaveCount(0);
      // The conversation is gone from the screen, so no turn text is left behind.
      await expect(page.getByText('Mostly school, I guess.')).toHaveCount(0);
      await shot(page, 'b-conduct-ended-card', size);
      expect(session.count('/v1/sessions/end')).toBe(0);
      await page.getByRole('button', { name: 'Return to scenarios' }).click();
      await expect(page.getByRole('heading', { level: 1, name: 'What would you like to practice?' })).toBeVisible();
      expect(session.count('/v1/sessions/end')).toBe(0);
    });

    test(`targeted abuse on the first turn ends the session at once (${size})`, async ({ page }) => {
      const session = await startTextSession(page);
      await send(page, `This is a ${THREAT}.`);
      await expect(page.getByRole('heading', { name: ENDED_TITLE })).toBeVisible();
      await expect(warningStrip(page)).toHaveCount(0);
      await expect(endButton(page)).toHaveCount(0);
      await expect(timer(page)).toHaveCount(0);
      await expect(composer(page)).toHaveCount(0);
      expect(session.count('/v1/sessions/turns')).toBe(1);
      expect(session.count('/v1/sessions/end')).toBe(0);
    });
  });
}
