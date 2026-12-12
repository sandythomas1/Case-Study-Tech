import { expect, test } from '@playwright/test';
import { beat, caption } from './support/pr-demo';

// #211 PR demo and AC1 evidence: the sign-in card shows the owner's banner text, and the old text is gone.
// Only the local static export is reachable. Google's sign-in script is replaced by a stub that draws a
// labelled placeholder button, so no real Google request is made; every other host is aborted.
const GOOGLE_SCRIPT = 'https://accounts.google.com/gsi/client';
const GOOGLE_STUB = `window.google = { accounts: { id: {
  initialize() {},
  renderButton(element) { element.textContent = 'Google sign-in (stubbed in this test)'; },
} } };`;
const NEW_TEXT = "Practice sessions and written feedback work now. Scores aren't shown yet.";
const OLD_TEXT = /aren't available yet|deleting your account work now/;
const SHOTS_DIR = process.env.SHOTS_DIR ?? '../screenshots';

test('AC1 · the sign-in card shows the new Preview banner', async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) =>
    route.request().url() === GOOGLE_SCRIPT
      ? route.fulfill({ contentType: 'text/javascript', body: GOOGLE_STUB })
      : route.abort(),
  );
  await page.goto('/');
  await caption(page, 'AC1 · Sign-in card: the Preview banner says sessions and written feedback work', 0);
  await expect(page.getByText('Preview', { exact: true })).toBeVisible();
  await expect(page.getByText(NEW_TEXT)).toBeVisible();
  await expect(page.getByText(OLD_TEXT)).toHaveCount(0);
  await beat(page, 1500);
  if (!process.env.PR_DEMO) await page.screenshot({ path: `${SHOTS_DIR}/sign-in-card-preview-banner.png` });
});
