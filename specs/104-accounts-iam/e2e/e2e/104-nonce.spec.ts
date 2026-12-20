import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { MockApi, ok, openSignIn, signIn } from './support/api';
import { beat, caption } from './support/pr-demo';

// #104: a web Google credential is tied to the page that asked for it. The browser is real Chromium on
// the web build, and the check is the accounts service's own `check_nonce`. Google is a stub that puts
// the nonce it was given in an unsigned, synthetic credential, as Google does in a signed one.
// Also the PR demo: captions are no-ops unless PR_DEMO=1.
const REPO = process.env.REPO ?? join(__dirname, '..', '..', '..', '..');
const SHOTS = process.env.SHOTS ?? join(REPO, 'specs', '104-accounts-iam', 'screenshots');

const CHECK = `
import json, sys
from cst_accounts.domain import Rejected
from cst_accounts.google_credential import check_nonce
body = json.load(sys.stdin)
try:
    check_nonce(body["credential"], body.get("nonce"))
    print("accepted")
except Rejected:
    print("refused")
`;
type Body = { credential: string; nonce?: string };
const service = (body: Body) =>
  execFileSync('uv', ['run', '--quiet', '--project', join(REPO, 'services', 'accounts'), '--python', '3.12', 'python', '-c', CHECK], {
    cwd: join(REPO, 'services', 'accounts'),
    input: JSON.stringify(body),
    encoding: 'utf8',
  }).trim();

const segment = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
const credentialFor = (nonce: string) =>
  [segment({ alg: 'none' }), segment({ aud: 'web.example.test', azp: 'web.example.test', nonce }), segment('unsigned')].join('.');

// Records each sign-in the page sends, and answers with the service's own decision.
async function open(page: Page, { failFirst = false } = {}) {
  const sent: Body[] = [];
  const asked: string[] = [];
  await page.exposeFunction('issueCredential', (nonce: string) => {
    asked.push(nonce);
    return credentialFor(nonce);
  });
  const api = new MockApi();
  api.setAccess('a', 'approved');
  api.protectedRoute.a = () => ok({ scenarios: [] });
  await api.install(page);
  await page.route('https://accounts.google.com/gsi/client*', (route) =>
    route.fulfill({
      contentType: 'text/javascript',
      body: `window.google={accounts:{id:{initialize(o){window.__gsi=o;},disableAutoSelect(){},renderButton(e){
        const b=document.createElement('button');b.type='button';b.textContent='Continue with Google (test stub)';
        b.style.cssText='font:16px sans-serif;padding:10px 16px;min-height:44px';
        const o=window.__gsi;b.onclick=async()=>o.callback({credential:await window.issueCredential(o.nonce)});e.replaceChildren(b);}}}};`,
    }),
  );
  const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type' };
  await page.route('**/v1/auth/google', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const body = route.request().postDataJSON() as Body;
    sent.push(body);
    const status = failFirst && sent.length === 1 ? 503 : service(body) === 'accepted' ? 200 : 401;
    const tokens = { id_token: 'synthetic-id-a', refresh_token: 'synthetic-refresh-a', expires_in: 3600 };
    return route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(status === 200 ? tokens : { detail: 'synthetic' }) });
  });
  await openSignIn(page);
  return { sent, asked };
}

const signedIn = (page: Page) => expect(page.getByRole('heading', { level: 1, name: 'What would you like to practice?' })).toBeVisible();

test('a web sign-in carries its one-time value, and a stolen credential is refused without it', async ({ page }) => {
  const { sent, asked } = await open(page);
  await caption(page, 'Web sign-in: the page makes a one-time value and gives Google its hash', 2200);
  await page.screenshot({ path: join(SHOTS, 'sign-in.png') });
  await signIn(page, 'a');
  await signedIn(page);
  expect(sent).toHaveLength(1);
  const [{ credential, nonce }] = sent;
  expect(nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(asked).toEqual([createHash('sha256').update(nonce!).digest('hex')]);
  await caption(page, 'Accepted by the service: the one-time value matches the credential', 2200);

  expect(service({ credential })).toBe('refused');
  await caption(page, 'The same credential, stolen and sent alone: refused', 2200);
  expect(service({ credential, nonce: 'x'.repeat(43) })).toBe('refused');
  await caption(page, 'The same credential with a guessed value: refused', 2200);
  const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href]));
  expect(kept).not.toContain(nonce!);
  await beat(page, 600);
});

test('each attempt uses a new value', async ({ page }) => {
  const { sent, asked } = await open(page, { failFirst: true });
  await signIn(page, 'a');
  await expect(page.getByRole('alert')).toBeVisible();
  await caption(page, 'A failed attempt: the next one gets a new value', 1800);
  await signIn(page, 'a');
  await signedIn(page);
  expect(sent).toHaveLength(2);
  expect(sent[1]!.nonce).not.toBe(sent[0]!.nonce);
  expect(asked[1]).not.toBe(asked[0]);
  expect(service({ credential: sent[1]!.credential, nonce: sent[0]!.nonce })).toBe('refused');
  await caption(page, 'Signed in. The first value does not work with the second credential', 2200);
});
