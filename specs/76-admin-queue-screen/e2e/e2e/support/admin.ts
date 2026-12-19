import { expect, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MockApi, ok, openSignIn, refused, signIn, type Account, type Call, type Reply } from './api';

// #76 QA helpers: a small stateful stand-in for the #73 admin API. Account "a" is the admin unless a
// test says otherwise. Every name is synthetic and every email is on example.com.
export const SHOTS = process.env.SHOTS_DIR ?? join(__dirname, '..', '..', '..', 'screenshots');
mkdirSync(SHOTS, { recursive: true });

const library = JSON.parse(readFileSync(join(__dirname, 'library.json'), 'utf8')) as unknown;

export const sizes = { '1280': { width: 1280, height: 800 }, '390': { width: 390, height: 844 } } as const;
export type Size = keyof typeof sizes;

export type Row = {
  uid: string;
  display_name: string;
  email: string;
  state: 'pending' | 'approved' | 'denied';
  requested_at: string;
  decided_at: string | null;
  version: number;
};
const row = (uid: string, display_name: string, email: string, state: Row['state'], requested_at: string, version = 1): Row => ({
  uid, display_name, email, state, requested_at, decided_at: state === 'pending' ? null : '2026-12-18T16:00:00Z', version,
});

export const people = (): Row[] => [
  row('uid-maria', 'Maria Lopez', 'maria.lopez@example.com', 'pending', '2026-12-18T22:05:00Z'),
  row('uid-devon', 'Devon Reed', 'devon.reed@example.com', 'pending', '2026-12-18T17:40:00Z'),
  row('uid-noname', '', 'no.name@example.com', 'pending', '2026-12-17T20:15:00Z'),
  row('uid-sam', 'Sam Kim', 'sam.kim@example.com', 'approved', '2026-12-16T19:30:00Z', 2),
  row('uid-riley', 'Riley Chen', 'riley.chen@example.com', 'denied', '2026-12-15T18:00:00Z', 2),
];
export const longPerson = (): Row =>
  row('uid-long', 'Alexandrina Bartholomew-Featherstonehaugh de la Cruz Montgomery-Wellington', `${'alexandrina.bartholomew.featherstonehaugh.montgomery.wellington1'}@long-department-name.school-of-counseling.example.com`, 'pending', '2026-12-18T21:00:00Z');
export const unbrokenPerson = (): Row =>
  row('uid-unbroken', 'W'.repeat(80), 'unbroken.name@example.com', 'pending', '2026-12-18T20:00:00Z');

export const PATHS = { list: '/v1/admin/access-requests', decide: '/v1/admin/access-decisions' };
const after = { approve: 'approved', deny: 'denied', revoke: 'denied' } as const;

export class AdminServer {
  admins = new Set<Account>(['a']);
  // Answers the next decision instead of the normal one.
  nextDecision?: (apply: () => Reply) => Reply | Promise<Reply>;
  nextList?: () => Reply | Promise<Reply>;
  // Holds every admin answer until it resolves.
  gate?: Promise<void>;

  constructor(public api: MockApi, public rows: Row[]) {}

  decisions = () => this.api.calls.filter((c) => c.path === PATHS.decide);
  lists = () => this.api.calls.filter((c) => c.path === PATHS.list);

  async handle(call: Call): Promise<Reply> {
    if (this.gate) await this.gate;
    if (call.path === PATHS.list && this.nextList) {
      const next = this.nextList;
      this.nextList = undefined;
      return next();
    }
    if (!this.admins.has(call.account!)) return refused('not_authorized');
    if (call.path === PATHS.list) {
      const query = new URLSearchParams(call.search);
      const state = query.get('state');
      const limit = Number(query.get('limit'));
      // Like the server's, the cursor is a position in the whole queue, so a decision on page 1
      // never shifts page 2.
      const from = Number((query.get('cursor') ?? 'c0').slice(1));
      const found = this.rows.map((r, at) => ({ r, at })).filter(({ r, at }) => at >= from && (state === 'all' || r.state === state));
      const page = found.slice(0, limit);
      return ok({ requests: page.map(({ r }) => r), next_cursor: found.length > limit ? `c${page[page.length - 1].at + 1}` : null });
    }
    const { uid, action, version } = JSON.parse(call.body ?? '{}') as { uid: string; action: keyof typeof after; version: number };
    const apply = (): Reply => {
      const target = this.rows.find((r) => r.uid === uid);
      if (!target) return { status: 404, body: { detail: 'access_request_not_found' } };
      if (target.version !== version) return { status: 409, body: { detail: 'version_conflict' } };
      target.state = after[action];
      target.version += 1;
      return ok({ uid, state: target.state, version: target.version });
    };
    const next = this.nextDecision;
    this.nextDecision = undefined;
    return next ? next(apply) : apply();
  }
}

// Installs the mocks: `access` is each account's own student access.
export async function install(page: Page, options: { rows?: Row[]; access?: string } = {}) {
  const api = new MockApi();
  const server = new AdminServer(api, options.rows ?? people());
  for (const account of ['a', 'b', 'c'] as const) {
    api.setAccess(account, options.access ?? 'approved');
    api.protectedRoute[account] = (call) => {
      if (call?.path.startsWith('/v1/admin/')) return server.handle(call);
      if (call?.path === '/v1/scenarios') return ok(library);
      return { status: 404, body: { detail: 'not_found' } };
    };
  }
  await api.install(page);
  return server;
}

export const entryLink = (page: Page) => page.getByRole('link', { name: 'Review access requests' });
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
export const rowOf = (page: Page, uid: string) => page.getByTestId(`admin-request-${uid}`);
export const rows = (page: Page) => page.getByTestId(/^admin-request-/);

export async function openAccount(page: Page, account: Account) {
  await openSignIn(page);
  await signIn(page, account);
  await expect(page.getByRole('heading', { level: 1, name: 'What would you like to practice?' })).toBeVisible();
  const name = { name: 'Account', exact: true } as const;
  await page.getByRole('tab', name).or(page.getByRole('link', name)).or(page.getByRole('button', name)).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Account' })).toBeVisible();
}

// Signs in as the admin and opens the queue the way the admin does: from the Account tab.
export async function openQueue(page: Page) {
  await openAccount(page, 'a');
  await entryLink(page).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Access requests' })).toBeVisible();
  // Wait for the answer itself, not for any loading words, which may change.
  await expect(page.getByTestId('admin-requests').or(page.getByTestId('admin-empty'))).toBeVisible();
}

// Opens an address inside the running app, as the browser's own Back or Forward does. A full page
// load would end the sign-in first: on web it lives in memory only.
export async function visitInApp(page: Page, path: string) {
  await page.evaluate((to) => {
    window.history.pushState(null, '', to);
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
  }, path);
}

export async function chooseFilter(page: Page, name: 'Pending' | 'Approved' | 'Denied' | 'All') {
  await page.getByRole('group', { name: 'Show requests' }).getByRole('button', { name, exact: true }).click();
  await expect(page.getByText('Loading access requests…')).toHaveCount(0);
}

// What has keyboard focus: its role, accessible name or text, and test id.
export const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return {
      role: el?.getAttribute('role') ?? el?.tagName.toLowerCase() ?? '',
      name: (el?.getAttribute('aria-label') ?? el?.textContent ?? '').trim(),
      testId: el?.getAttribute('data-testid') ?? '',
    };
  });

export const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
