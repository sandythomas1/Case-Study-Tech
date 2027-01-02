import { expect, type Locator, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// #241 copy of #45's mock (adds deletionReply and delayMs). Synthetic accounts only. Tokens are fixed fake strings, never a real JWT.
export const API = 'https://api.example.test';
export type Account = 'a' | 'b' | 'c';
export type Reply = { status: number; body?: unknown; abort?: boolean };
type Responder = (call?: Call) => Reply | Promise<Reply>;

export const ok = (body: unknown): Reply => ({ status: 200, body });
export const state = (value: string): Reply => ok({ state: value });
export const refused = (detail: string): Reply => ({ status: 403, body: { detail } });
export const outage: Reply = { status: 503, body: { detail: 'unavailable' } };

export type Call = { method: string; path: string; account?: Account; body: string | null };

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, content-type',
  'access-control-allow-methods': 'GET, POST',
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

// The accounts service, mocked. Each account has a responder per route that tests change as they go.
export class MockApi {
  calls: Call[] = [];
  access: Record<Account, Responder> = { a: () => state('missing'), b: () => state('missing'), c: () => state('missing') };
  request: Record<Account, Responder> = { a: () => state('pending'), b: () => state('pending'), c: () => state('pending') };
  protectedRoute: Record<Account, Responder> = { a: () => ok({}), b: () => ok({}), c: () => ok({}) };
  // #45: the sign-in exchange's answer when set (a refused sign-in), and whether Google's script loads.
  authReply: Reply | undefined;
  googleReachable = true;
  // #241: a deletion request that fails, and a pause before every answer so the busy state is real.
  deletionReply: Reply = { status: 202, body: { accepted: true } };
  delayMs = 0;

  setAccess(account: Account, value: string | Reply) {
    const reply = typeof value === 'string' ? state(value) : value;
    this.access[account] = () => reply;
  }

  // Holds the next GET /v1/access for `account` until the returned release is called.
  holdAccess(account: Account) {
    const gate = deferred<Reply>();
    this.access[account] = () => gate.promise;
    return gate.resolve;
  }

  count(method: string, path: string, account?: Account) {
    return this.calls.filter((c) => c.method === method && c.path === path && (!account || c.account === account)).length;
  }

  // Calls to anything other than auth, the access routes and deletion.
  protectedCalls() {
    const allowed = ['/v1/auth/google', '/v1/auth/refresh', '/v1/access', '/v1/access/request', '/v1/account/deletion'];
    return this.calls.filter((c) => !allowed.includes(c.path));
  }

  async install(page: Page) {
    await page.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.hostname === '127.0.0.1') return route.continue();
      if (url.href.startsWith('https://accounts.google.com/gsi/client')) {
        if (!this.googleReachable) return route.abort();
        return route.fulfill({ contentType: 'text/javascript', body: googleStub });
      }
      if (url.origin !== API) return route.abort();
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
      const auth = request.headers()['authorization'];
      const tokenAccount = auth?.match(/^Bearer synthetic-id-([abc])$/)?.[1] as Account | undefined;
      const call: Call = { method: request.method(), path: url.pathname, account: tokenAccount, body: request.postData() };
      this.calls.push(call);
      if (this.delayMs > 0) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
      const reply = await this.reply(call);
      if (reply.abort) return route.abort("failed").catch(() => undefined);
      return route.fulfill({
        status: reply.status,
        headers: cors,
        contentType: 'application/json',
        body: JSON.stringify(reply.body ?? {}),
      }).catch(() => undefined); // the page may have moved on
    });
  }

  private async reply(call: Call): Promise<Reply> {
    if (call.path === '/v1/auth/google') {
      if (this.authReply) return this.authReply;
      const credential = JSON.parse(call.body ?? '{}').credential as string;
      const account = credential.match(/^synthetic-google-credential-([abc])$/)?.[1] as Account;
      call.account = account;
      return ok({ id_token: `synthetic-id-${account}`, refresh_token: `synthetic-refresh-${account}`, expires_in: 3600 });
    }
    const account = call.account;
    if (!account) return { status: 401, body: { detail: 'invalid_token' } };
    if (call.path === '/v1/access' && call.method === 'GET') return this.access[account]();
    if (call.path === '/v1/access/request' && call.method === 'POST') return this.request[account]();
    if (call.path === '/v1/account/deletion' && call.method === 'POST') return this.deletionReply;
    return this.protectedRoute[account](call);
  }
}

// Google Identity Services, stubbed: the button hands the app a synthetic credential for the
// account named in window.__qaAccount.
const googleStub = `window.google={accounts:{id:{
  initialize(o){window.__gsiCallback=o.callback;},
  renderButton(e){const b=document.createElement('button');b.type='button';b.textContent='Continue with Google (test stub)';
    b.style.cssText='font:16px sans-serif;padding:10px 16px;min-height:44px';
    b.onclick=()=>window.__gsiCallback({credential:'synthetic-google-credential-'+(window.__qaAccount||'a')});e.replaceChildren(b);},
  disableAutoSelect(){}}}};`;

export async function signIn(page: Page, account: Account) {
  await page.evaluate((a) => ((window as unknown as { __qaAccount: string }).__qaAccount = a), account);
  await page.getByRole('button', { name: 'Continue with Google (test stub)' }).click();
}

export async function openSignIn(page: Page, path = '/sign-in') {
  await page.goto(path);
  await expect(page.getByRole('button', { name: 'Continue with Google (test stub)' })).toBeVisible();
}

export const h1 = (page: Page) => page.getByRole('heading', { level: 1 });

export async function expectScreen(page: Page, title: string) {
  await expect(h1(page)).toHaveText(title);
}

// Focus is on the screen's level-1 heading.
export async function expectFocusOnH1(page: Page, title: string) {
  await expect.poll(() => page.evaluate(() => {
    const el = document.activeElement;
    const level1 = el && (el.tagName === 'H1' || (el.getAttribute('role') === 'heading' && el.getAttribute('aria-level') === '1'));
    return level1 ? el.textContent : null;
  })).toBe(title);
}

export async function focusedText(page: Page) {
  return page.evaluate(() => document.activeElement?.textContent ?? '');
}

// Text that must never reach a student on these screens.
export async function expectNoLeaks(page: Page) {
  const text = await page.evaluate(() => document.body.innerText);
  expect(text).not.toMatch(/synthetic-(id|refresh|google)|bearer|@|\btoken\b|\bprofile\b|access_\w+|\b(403|401|503)\b/i);
  // No bare status labels (the copy may say "approved" inside a sentence, as ui.md does).
  const lines = text.split('\n').map((line) => line.trim().toLowerCase());
  for (const label of ['missing', 'pending', 'denied', 'approved', 'checking', 'error']) expect(lines).not.toContain(label);
}

// The module id of src/auth/runtime.ts in the export, found by its unique createTransport call.
export function runtimeModuleId(distDir: string): number {
  const dir = join(distDir, '_expo/static/js/web');
  for (const file of readdirSync(dir)) {
    const source = readFileSync(join(dir, file), 'utf8');
    const at = source.indexOf(`createTransport)("${API}"`);
    if (at < 0) continue;
    const match = source.slice(at).match(/\},(\d+),\[/);
    if (match) return Number(match[1]);
  }
  throw new Error('runtime module not found');
}

// Stands in for a protected screen (#28 onwards) making `n` concurrent protected requests through
// the app's own session.protectedRequest seam. Returns each call's outcome.
export async function protectedRequests(page: Page, moduleId: number, n: number) {
  return page.evaluate(async ({ id, n }) => {
    type S = { protectedRequest(path: string): Promise<unknown> };
    const runtime = (window as unknown as { __r(id: number): { session: S } }).__r(id);
    const results = await Promise.allSettled(Array.from({ length: n }, () => runtime.session.protectedRequest('/v1/me')));
    // Class names are minified in the export: ApiError carries a status, AccessUnavailable does not.
    return results.map((r) => {
      if (r.status === 'fulfilled') return 'ok';
      const reason = r.reason as { status?: number; code?: string; message: string };
      return reason.status ? `ApiError ${reason.status} ${reason.code}` : reason.message;
    });
  }, { id: moduleId, n });
}

// All axe violations (WCAG 2.0-2.2 A/AA and best practice).
export async function axeViolations(page: Page) {
  await page.addScriptTag({ path: require.resolve('axe-core/axe.min.js') });
  return page.evaluate(async () => {
    type Axe = { run(context: unknown, options: unknown): Promise<{ violations: { id: string; nodes: { target: string[] }[] }[] }> };
    const axe = (window as unknown as { axe: Axe }).axe;
    const result = await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
    });
    return result.violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(' ')).join(', ')}`);
  });
}

export function liveRole(locator: Locator) {
  return locator.evaluate((el) => {
    let node: Element | null = el;
    while (node) {
      const role = node.getAttribute('role');
      const live = node.getAttribute('aria-live');
      if (role === 'alert' || role === 'status' || live) return `${role ?? ''}|${live ?? ''}`;
      node = node.parentElement;
    }
    return 'none';
  });
}
