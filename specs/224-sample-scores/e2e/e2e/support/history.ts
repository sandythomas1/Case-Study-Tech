import { expect, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MockApi, ok, openSignIn, signIn, type Account, type Reply } from './api';

// #224 (copied from #41) QA helpers. Synthetic accounts against the mocked accounts service: GET /v1/scenarios gets the
// synthetic library, GET /v1/scores the history each test gives the account. Every other host is
// aborted. Captures go to specs/224-sample-scores/screenshots (SHOTS_DIR overrides).
export const SHOTS = process.env.SHOTS_DIR ?? join(__dirname, '..', '..', '..', 'screenshots');
mkdirSync(SHOTS, { recursive: true });

const repo = join(__dirname, '..', '..', '..', '..', '..');
const library = JSON.parse(readFileSync(join(__dirname, 'library.json'), 'utf8')) as unknown;
// The contract's synthetic history fixture (report contract v1 §7), sent as the accounts service
// sends a history: `synthetic: false`, which is all a deploy build accepts. The data stays synthetic.
const contractFixture = JSON.parse(readFileSync(join(repo, 'report', 'fixtures', 'v1', 'history.json'), 'utf8')) as {
  entries: unknown[];
};
export const fixture = { ...contractFixture, synthetic: false };
export const history = (entries: unknown[]) => ({ ...fixture, entries });

export const sizes = {
  desktop: { width: 1280, height: 800 },
  mobile: { width: 390, height: 844 },
} as const;

export const TITLE = 'Your practice over time';

export async function signInWithHistory(page: Page, histories: Partial<Record<Account, () => Reply>>) {
  const api = new MockApi();
  for (const account of ['a', 'b', 'c'] as const) {
    api.setAccess(account, 'approved');
    api.protectedRoute[account] = (call) => {
      if (call?.path === '/v1/scenarios') return ok(library);
      if (call?.path === '/v1/scores') return (histories[account] ?? (() => ok(history([]))))();
      return { status: 404, body: { detail: 'not_found' } };
    };
  }
  await api.install(page);
  return api;
}

export async function openHistoryAs(page: Page, account: Account) {
  await openSignIn(page);
  await signIn(page, account);
  await expect(page.getByRole('heading', { level: 1, name: 'What would you like to practice?' })).toBeVisible();
  await page.getByRole('tab', { name: 'Score history' }).or(page.getByRole('link', { name: 'Score history' })).or(page.getByRole('button', { name: 'Score history' })).first().click();
  await expect(page.getByRole('heading', { level: 1, name: TITLE })).toBeVisible();
  await expect(page.getByText('Loading your scores…')).toHaveCount(0);
}
