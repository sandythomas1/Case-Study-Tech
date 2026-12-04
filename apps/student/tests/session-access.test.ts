import {
  AccessUnavailable,
  Session,
  parseAccessState,
  type SessionState,
  type TokenStore,
  type Transport,
} from '../src/auth/session';
import { ApiError } from '../src/auth/transport';

const beingDeleted = "This account is being deleted, so you can't sign in to it.";
const expired = 'Your sign-in expired. Please sign in again.';

type Held = { resolve(value: unknown): void; reject(error: unknown): void };

// A fake accounts API. `access` answers GET /v1/access; `request` answers the access request.
function setup(options: { access?: () => unknown; request?: () => unknown } = {}) {
  let saved: string | null = null;
  const writes: string[] = [];
  const store: TokenStore = {
    read: async () => saved,
    write: async (value) => {
      writes.push(value);
      saved = value;
    },
    clear: async () => {
      saved = null;
    },
  };
  let access = options.access ?? (() => ({ state: 'approved' }));
  let request = options.request ?? (() => ({ state: 'pending' }));
  const api = jest.fn<Promise<unknown>, Parameters<Transport>>(async (path) => {
    if (path === '/v1/access') return access();
    if (path === '/v1/access/request') return request();
    if (path === '/v1/account/deletion') return { accepted: true };
    if (path === '/v1/auth/google' || path === '/v1/auth/refresh')
      return { id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 };
    throw new ApiError(404);
  });
  return {
    session: new Session(api, store),
    api,
    store,
    writes,
    saved: () => saved,
    answerAccess(next: () => unknown) {
      access = next;
    },
    answerRequest(next: () => unknown) {
      request = next;
    },
  };
}

// The next call to `path` waits until the test settles it.
function hold(api: jest.Mock<Promise<unknown>, Parameters<Transport>>, path: string): Held {
  const held = {} as Held;
  const original = api.getMockImplementation();
  let used = false;
  api.mockImplementation((...args) => {
    if (!used && args[0] === path) {
      used = true;
      return new Promise((resolve, reject) => {
        held.resolve = resolve;
        held.reject = reject;
      });
    }
    return original!(...args);
  });
  return held;
}

const calls = (api: jest.Mock, path: string, method?: string) =>
  api.mock.calls.filter(([p, m]) => p === path && (method === undefined || m === method));

const accessOf = (state: SessionState) => (state.status === 'authenticated' ? state.access : undefined);
const noticeOf = (state: SessionState) =>
  state.status === 'authenticated' ? state.accessNotice?.kind : undefined;

const flush = () => new Promise((resolve) => setImmediate(resolve));

function expireIdToken() {
  const now = Date.now();
  jest.spyOn(Date, 'now').mockReturnValue(now + 3_600_000);
}

afterEach(() => {
  jest.restoreAllMocks();
});

describe('reading the access state', () => {
  it.each(['missing', 'pending', 'approved', 'denied'])('accepts exactly %s', (state) => {
    expect(parseAccessState({ state })).toBe(state);
  });

  it.each([
    ['an empty object', {}],
    ['upper case', { state: 'APPROVED' }],
    ['padding', { state: 'approved ' }],
    ['a boolean', { state: true }],
    ['a list', { state: ['approved'] }],
    ['a nested object', { state: { value: 'approved' } }],
    ['an inherited state', Object.create({ state: 'approved' }) as unknown],
    ['a token bundle', { id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 }],
    ['a string', 'approved'],
    ['null', null],
    ['an array', ['approved']],
    ['an unknown state', { state: 'revoked' }],
  ])('rejects %s', (_, body) => {
    expect(parseAccessState(body)).toBeUndefined();
  });

  it.each([
    ['an unreadable body', () => ({ state: 'APPROVED' })],
    ['a token-shaped body', () => ({ id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 })],
    ['a service outage', () => { throw new ApiError(503); }],
    ['a server error', () => { throw new ApiError(500); }],
    ['an unknown refusal', () => { throw new ApiError(403); }],
    ['a refusal meant for protected routes', () => { throw new ApiError(403, 'access_not_approved'); }],
    ['a network failure', () => { throw new TypeError('Network request failed'); }],
    ['a timeout', () => { throw Object.assign(new Error('timed out'), { name: 'TimeoutError' }); }],
  ])('shows the error state, never approved, after %s', async (_, answer) => {
    const { session, saved } = setup({ access: answer });
    await session.signIn('credential');
    expect(session.state).toEqual({ status: 'authenticated', account: expect.any(Number), access: 'error' });
    // An access problem is not a sign-in problem: the student stays signed in.
    expect(saved()).toBe('refresh-token');
  });

  it('asks for access with the new ID token and never calls /v1/me', async () => {
    const { session, api } = setup();
    await session.signIn('credential');
    expect(calls(api, '/v1/access')).toEqual([['/v1/access', 'GET', undefined, 'id-token']]);
    expect(calls(api, '/v1/me')).toHaveLength(0);
    expect(session.state).toEqual({ status: 'authenticated', account: expect.any(Number), access: 'approved' });
  });

  it('stays at checking, not approved, until the answer arrives', async () => {
    const { session, api } = setup();
    const held = hold(api, '/v1/access');
    const signIn = session.signIn('credential');
    await flush();
    expect(accessOf(session.state)).toBe('checking');
    held.resolve({ state: 'approved' });
    await signIn;
    expect(accessOf(session.state)).toBe('approved');
  });

  it('ends the session as expired when the access check is refused as signed out', async () => {
    const { session, saved } = setup({ access: () => { throw new ApiError(401); } });
    await session.signIn('credential');
    expect(session.state).toEqual({ status: 'anonymous', notice: expired });
    expect(saved()).toBeNull();
  });

  it('ends the session when the access check finds a pending deletion', async () => {
    const { session, saved } = setup({ access: () => { throw new ApiError(403, 'account_deletion_pending'); } });
    await session.signIn('credential');
    expect(session.state).toEqual({ status: 'error', error: beingDeleted });
    expect(saved()).toBeNull();
  });

  it('keeps only the refresh token in the store, and a fresh session starts at checking', async () => {
    const { session, api, store, writes } = setup();
    await session.signIn('credential');
    expect(accessOf(session.state)).toBe('approved');
    expect(writes).toEqual(['refresh-token']);
    const next = new Session(api, store);
    const held = hold(api, '/v1/access');
    const restore = next.restore();
    await flush();
    expect(accessOf(next.state)).toBe('checking');
    expect(calls(api, '/v1/access')).toHaveLength(2);
    held.resolve({ state: 'pending' });
    await restore;
    expect(accessOf(next.state)).toBe('pending');
  });

  it('lets restore finish when the student signs out during the access check', async () => {
    const { session, api, store } = setup();
    await store.write('saved');
    hold(api, '/v1/access');
    const restore = session.restore();
    await flush();
    await session.signOut();
    await expect(restore).resolves.toBeUndefined();
    expect(session.state).toEqual({ status: 'anonymous' });
  });
});

describe('switching accounts', () => {
  it("never applies the previous account's late answer to the current one", async () => {
    const { session, api, answerAccess } = setup();
    const held = hold(api, '/v1/access');
    const first = session.signIn('account-a');
    await flush();
    await session.signOut();
    answerAccess(() => ({ state: 'pending' }));
    await session.signIn('account-b');
    expect(accessOf(session.state)).toBe('pending');
    held.resolve({ state: 'approved' });
    await first;
    await flush();
    expect(accessOf(session.state)).toBe('pending');
  });

  it('starts every sign-in at checking with no notice from the previous one', async () => {
    const { session, api, answerAccess } = setup({ access: () => ({ state: 'missing' }) });
    await session.signIn('account-a');
    await session.requestAccess();
    expect(noticeOf(session.state)).toBe('saved');
    await session.signOut();
    answerAccess(() => ({ state: 'missing' }));
    const held = hold(api, '/v1/access');
    const next = session.signIn('account-b');
    await flush();
    expect(session.state).toEqual({ status: 'authenticated', account: expect.any(Number), access: 'checking' });
    held.resolve({ state: 'missing' });
    await next;
    expect(noticeOf(session.state)).toBeUndefined();
  });
});

describe('re-checking access', () => {
  it('joins a check already in flight instead of sending another', async () => {
    const { session, api } = setup({ access: () => ({ state: 'pending' }) });
    await session.signIn('credential');
    const held = hold(api, '/v1/access');
    const checks = [session.checkAccess(), session.checkAccess(), session.checkAccess(true)];
    await flush();
    expect(calls(api, '/v1/access')).toHaveLength(2);
    held.resolve({ state: 'pending' });
    await Promise.all(checks);
  });

  it('applies only the newest check when answers arrive out of order', async () => {
    const { session, api } = setup();
    await session.signIn('credential');
    const older = hold(api, '/v1/access');
    const first = session.checkAccess();
    await flush();
    const newer = hold(api, '/v1/access');
    session.accessRevoked(session.state.status === 'authenticated' ? session.state.account : -1);
    await flush();
    newer.resolve({ state: 'denied' });
    await flush();
    older.resolve({ state: 'approved' });
    await first;
    await flush();
    expect(accessOf(session.state)).toBe('denied');
  });

  it('keeps an approved student on their screen when a re-check errors', async () => {
    const { session, answerAccess } = setup();
    await session.signIn('credential');
    answerAccess(() => { throw new ApiError(503); });
    await session.checkAccess();
    expect(accessOf(session.state)).toBe('approved');
  });

  it.each(['missing', 'pending', 'denied'])(
    'says access has changed when a re-check finds an approved student is now %s',
    async (state) => {
      const { session, answerAccess } = setup();
      await session.signIn('credential');
      answerAccess(() => ({ state }));
      await session.checkAccess();
      expect(accessOf(session.state)).toBe(state);
      expect(noticeOf(session.state)).toBe('changed');
    },
  );

  it('gives no notice when a re-check finds a waiting student is now denied', async () => {
    const { session, answerAccess } = setup({ access: () => ({ state: 'pending' }) });
    await session.signIn('credential');
    answerAccess(() => ({ state: 'denied' }));
    await session.checkAccess();
    expect(accessOf(session.state)).toBe('denied');
    expect(noticeOf(session.state)).toBeUndefined();
  });

  it('never upgrades a waiting student when a re-check errors', async () => {
    const { session, answerAccess } = setup({ access: () => ({ state: 'pending' }) });
    await session.signIn('credential');
    answerAccess(() => ({ state: 'approved ' }));
    await session.checkAccess();
    expect(accessOf(session.state)).toBe('pending');
  });

  it('says "still waiting" after a manual check that finds no change, once per press', async () => {
    const { session } = setup({ access: () => ({ state: 'pending' }) });
    await session.signIn('credential');
    await session.checkAccess(true);
    const first = session.state.status === 'authenticated' ? session.state.accessNotice : undefined;
    expect(first?.kind).toBe('stillWaiting');
    await session.checkAccess(true);
    const second = session.state.status === 'authenticated' ? session.state.accessNotice : undefined;
    expect(second?.kind).toBe('stillWaiting');
    expect(second?.id).not.toBe(first?.id);
  });

  it('says the check failed after a manual check that errors while waiting', async () => {
    const { session, answerAccess } = setup({ access: () => ({ state: 'pending' }) });
    await session.signIn('credential');
    answerAccess(() => { throw new ApiError(503); });
    await session.checkAccess(true);
    expect(accessOf(session.state)).toBe('pending');
    expect(noticeOf(session.state)).toBe('checkFailed');
  });

  it('adds no notice to a background check that finds no change', async () => {
    const { session } = setup({ access: () => ({ state: 'pending' }) });
    await session.signIn('credential');
    await session.checkAccess();
    expect(noticeOf(session.state)).toBeUndefined();
  });

  it('moves a waiting student to approved when a check says so', async () => {
    const { session, answerAccess } = setup({ access: () => ({ state: 'pending' }) });
    await session.signIn('credential');
    answerAccess(() => ({ state: 'approved' }));
    await session.checkAccess();
    expect(accessOf(session.state)).toBe('approved');
  });

  it('re-reads access with the new token after every token refresh', async () => {
    const { session, api, answerAccess } = setup();
    await session.signIn('credential');
    expireIdToken();
    api.mockImplementationOnce(async () => ({ id_token: 'rotated-id', refresh_token: 'rotated', expires_in: 3600 }));
    answerAccess(() => ({ state: 'pending' }));
    await expect(session.accessToken()).resolves.toBe('rotated-id');
    await flush();
    expect(calls(api, '/v1/access').at(-1)).toEqual(['/v1/access', 'GET', undefined, 'rotated-id']);
    expect(accessOf(session.state)).toBe('pending');
  });

  it('sends nothing for a signed-out session', async () => {
    const { session, api } = setup();
    await session.checkAccess(true);
    await session.requestAccess();
    expect(api).not.toHaveBeenCalled();
  });
});

describe('requesting access', () => {
  const missing = () => ({ state: 'missing' });

  it('sends one empty POST only when asked, then shows the request is saved', async () => {
    const { session, api } = setup({ access: missing });
    await session.signIn('credential');
    await session.checkAccess(true);
    expect(calls(api, '/v1/access/request')).toHaveLength(0);
    await session.requestAccess();
    expect(calls(api, '/v1/access/request')).toEqual([['/v1/access/request', 'POST', undefined, 'id-token']]);
    expect(accessOf(session.state)).toBe('pending');
    expect(noticeOf(session.state)).toBe('saved');
  });

  it('sends exactly one POST for presses while the request is in flight', async () => {
    const { session, api } = setup({ access: missing });
    await session.signIn('credential');
    const held = hold(api, '/v1/access/request');
    const first = session.requestAccess();
    const second = session.requestAccess();
    await flush();
    held.resolve({ state: 'pending' });
    await Promise.all([first, second]);
    expect(calls(api, '/v1/access/request')).toHaveLength(1);
  });

  it.each(['approved', 'denied'])('goes straight to %s when the request answers so', async (state) => {
    const { session } = setup({ access: missing, request: () => ({ state }) });
    await session.signIn('credential');
    await session.requestAccess();
    expect(accessOf(session.state)).toBe(state);
    expect(noticeOf(session.state)).toBeUndefined();
  });

  it('shows a denied account with no way to ask again', async () => {
    const { session, api } = setup({ access: missing, request: () => { throw new ApiError(403, 'access_denied'); } });
    await session.signIn('credential');
    await session.requestAccess();
    expect(accessOf(session.state)).toBe('denied');
    await session.requestAccess();
    expect(calls(api, '/v1/access/request')).toHaveLength(1);
  });

  it('stops asking for an account whose profile cannot be used', async () => {
    const { session, api } = setup({ access: missing, request: () => { throw new ApiError(403, 'profile_unusable'); } });
    await session.signIn('credential');
    await session.requestAccess();
    expect(session.state).toMatchObject({ access: 'missing', requestBlocked: true, accessNotice: { kind: 'profileUnusable' } });
    await session.requestAccess();
    await session.checkAccess(true);
    expect(calls(api, '/v1/access/request')).toHaveLength(1);
    expect(session.state).toMatchObject({ access: 'missing', requestBlocked: true });
  });

  it('ends the session when the request finds a pending deletion', async () => {
    const { session } = setup({ access: missing, request: () => { throw new ApiError(403, 'account_deletion_pending'); } });
    await session.signIn('credential');
    await session.requestAccess();
    expect(session.state).toEqual({ status: 'error', error: beingDeleted });
  });

  it('ends the session as expired when the request is refused as signed out', async () => {
    const { session } = setup({ access: missing, request: () => { throw new ApiError(401); } });
    await session.signIn('credential');
    await session.requestAccess();
    expect(session.state).toEqual({ status: 'anonymous', notice: expired });
  });

  it('re-reads access after a failed request and shows the request landed when it did', async () => {
    const { session, api, answerAccess } = setup({ access: missing, request: () => { throw new ApiError(503); } });
    await session.signIn('credential');
    answerAccess(() => ({ state: 'pending' }));
    await session.requestAccess();
    expect(calls(api, '/v1/access/request')).toHaveLength(1);
    expect(accessOf(session.state)).toBe('pending');
    expect(noticeOf(session.state)).toBe('saved');
  });

  it.each([
    ['still missing', () => ({ state: 'missing' })],
    ['unreadable', () => { throw new TypeError('Network request failed'); }],
  ])('says the request did not go through when access is %s afterwards', async (_, after) => {
    const { session, api, answerAccess } = setup({ access: missing, request: () => { throw new TypeError('offline'); } });
    await session.signIn('credential');
    answerAccess(after);
    await session.requestAccess();
    expect(accessOf(session.state)).toBe('missing');
    expect(noticeOf(session.state)).toBe('requestFailed');
    expect(calls(api, '/v1/access/request')).toHaveLength(1);
  });

  it('treats an unreadable answer to the request as a failure', async () => {
    const { session } = setup({ access: missing, request: () => ({ state: 'APPROVED' }) });
    await session.signIn('credential');
    await session.requestAccess();
    expect(accessOf(session.state)).toBe('missing');
    expect(noticeOf(session.state)).toBe('requestFailed');
  });

  it.each(['pending', 'approved', 'denied', 'error'])('sends no request from %s', async (state) => {
    const { session, api } = setup({ access: () => (state === 'error' ? { state: 0 } : { state }) });
    await session.signIn('credential');
    await session.requestAccess();
    expect(calls(api, '/v1/access/request')).toHaveLength(0);
  });

  it('ignores a late request answer once a newer read has landed', async () => {
    const { session, api, answerAccess } = setup({ access: missing });
    await session.signIn('credential');
    const held = hold(api, '/v1/access/request');
    const request = session.requestAccess();
    await flush();
    expect(calls(api, '/v1/access/request')).toHaveLength(1);
    // While the request is out, a token refresh re-reads access and finds a newer answer.
    expireIdToken();
    answerAccess(() => ({ state: 'denied' }));
    await session.accessToken();
    await flush();
    expect(accessOf(session.state)).toBe('denied');
    held.resolve({ state: 'pending' });
    await request;
    expect(accessOf(session.state)).toBe('denied');
    expect(noticeOf(session.state)).toBeUndefined();
  });

  it('still applies the request answer when the newer read failed', async () => {
    const { session, api, answerAccess } = setup({ access: missing });
    await session.signIn('credential');
    const held = hold(api, '/v1/access/request');
    const request = session.requestAccess();
    await flush();
    expireIdToken();
    answerAccess(() => {
      throw new ApiError(503);
    });
    await session.accessToken();
    await flush();
    held.resolve({ state: 'pending' });
    await request;
    expect(accessOf(session.state)).toBe('pending');
    expect(noticeOf(session.state)).toBe('saved');
  });

  it('ignores a late request answer after the student signs out', async () => {
    const { session, api } = setup({ access: missing });
    await session.signIn('credential');
    const held = hold(api, '/v1/access/request');
    const request = session.requestAccess();
    await flush();
    await session.signOut();
    held.resolve({ state: 'approved' });
    await request;
    expect(session.state).toEqual({ status: 'anonymous' });
  });
});

describe('account actions in every access state', () => {
  it.each([
    ['checking', null],
    ['missing', { state: 'missing' }],
    ['pending', { state: 'pending' }],
    ['denied', { state: 'denied' }],
    ['error', { state: 'nope' }],
  ])('gives a token and accepts deletion with a bearer token from %s', async (_, answer) => {
    const { session, api } = setup({ access: () => answer });
    if (answer === null) {
      hold(api, '/v1/access');
      void session.signIn('credential');
      await flush();
    } else {
      await session.signIn('credential');
    }
    await expect(session.accessToken()).resolves.toBe('id-token');
    await session.deleteAccount(true);
    expect(calls(api, '/v1/account/deletion')).toEqual([
      ['/v1/account/deletion', 'POST', { confirmation: 'DELETE' }, 'id-token'],
    ]);
    expect(session.state.status).toBe('anonymous');
  });
});

describe('protected requests', () => {
  function protectedSetup() {
    const context = setup();
    context.api.mockImplementation(async (path) => {
      if (path === '/v1/scores') throw new ApiError(403, 'access_not_approved');
      if (path === '/v1/access') return { state: 'approved' };
      return { id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 };
    });
    return context;
  }

  it('returns the result for an approved student', async () => {
    const { session, api } = setup();
    api.mockImplementation(async (path) =>
      path === '/v1/scores'
        ? { scores: [] }
        : path === '/v1/access'
          ? { state: 'approved' }
          : { id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 },
    );
    await session.signIn('credential');
    await expect(session.protectedRequest('/v1/scores')).resolves.toEqual({ scores: [] });
    expect(calls(api, '/v1/scores')).toEqual([['/v1/scores', 'GET', undefined, 'id-token']]);
  });

  it.each(['checking', 'missing', 'pending', 'denied', 'error'])('sends nothing while %s', async (state) => {
    const { session, api } = setup({ access: () => (state === 'error' ? {} : { state }) });
    if (state === 'checking') {
      hold(api, '/v1/access');
      void session.signIn('credential');
      await flush();
    } else {
      await session.signIn('credential');
    }
    await expect(session.protectedRequest('/v1/scores')).rejects.toBeInstanceOf(AccessUnavailable);
    expect(calls(api, '/v1/scores')).toHaveLength(0);
  });

  it('turns three refusals at once into one re-check and the waiting state with a notice', async () => {
    const { session, api } = protectedSetup();
    await session.signIn('credential');
    const before = calls(api, '/v1/access').length;
    api.mockImplementation(async (path) => {
      if (path === '/v1/scores') throw new ApiError(403, 'access_not_approved');
      if (path === '/v1/access') return { state: 'pending' };
      throw new ApiError(404);
    });
    const results = await Promise.allSettled([
      session.protectedRequest('/v1/scores'),
      session.protectedRequest('/v1/scores'),
      session.protectedRequest('/v1/scores'),
    ]);
    await flush();
    expect(results.map(({ status }) => status)).toEqual(['rejected', 'rejected', 'rejected']);
    expect(calls(api, '/v1/scores')).toHaveLength(3);
    expect(calls(api, '/v1/access').length - before).toBe(1);
    expect(session.state).toMatchObject({ access: 'pending', accessNotice: { kind: 'changed' } });
  });

  it('treats access_denied on a protected request as a revoke too', async () => {
    const { session, api } = setup();
    await session.signIn('credential');
    api.mockImplementation(async (path) => {
      if (path === '/v1/scores') throw new ApiError(403, 'access_denied');
      if (path === '/v1/access') return { state: 'denied' };
      throw new ApiError(404);
    });
    await expect(session.protectedRequest('/v1/scores')).rejects.toBeInstanceOf(ApiError);
    await flush();
    expect(session.state).toMatchObject({ access: 'denied', accessNotice: { kind: 'changed' } });
  });

  it("ignores a refusal for a previous account's request", async () => {
    const { session, api } = setup();
    await session.signIn('account-a');
    const held = hold(api, '/v1/scores');
    const late = session.protectedRequest('/v1/scores');
    await flush();
    await session.signOut();
    await session.signIn('account-b');
    const before = calls(api, '/v1/access').length;
    held.reject(new ApiError(403, 'access_not_approved'));
    await expect(late).rejects.toBeInstanceOf(ApiError);
    await flush();
    expect(accessOf(session.state)).toBe('approved');
    expect(calls(api, '/v1/access')).toHaveLength(before);
  });

  it('drops a result that arrives after access changed', async () => {
    const { session, api } = setup();
    await session.signIn('credential');
    const held = hold(api, '/v1/scores');
    const late = session.protectedRequest('/v1/scores');
    await flush();
    api.mockImplementation(async (path) => (path === '/v1/access' ? { state: 'approved' } : { scores: [] }));
    session.accessRevoked(session.state.status === 'authenticated' ? session.state.account : -1);
    await flush();
    expect(accessOf(session.state)).toBe('approved');
    held.resolve({ scores: [{ private: true }] });
    await expect(late).rejects.toBeInstanceOf(AccessUnavailable);
  });

  it('ends the session when a protected request finds a pending deletion', async () => {
    const { session, api } = setup();
    await session.signIn('credential');
    api.mockImplementation(async (path) => {
      if (path === '/v1/scores') throw new ApiError(403, 'account_deletion_pending');
      return { state: 'approved' };
    });
    await expect(session.protectedRequest('/v1/scores')).rejects.toBeInstanceOf(ApiError);
    expect(session.state).toEqual({ status: 'error', error: beingDeleted });
  });

  it('ignores a revoke signal for a previous account', async () => {
    const { session, api } = setup();
    await session.signIn('account-a');
    const old = session.state.status === 'authenticated' ? session.state.account : -1;
    await session.signIn('account-b');
    const before = calls(api, '/v1/access').length;
    session.accessRevoked(old);
    expect(accessOf(session.state)).toBe('approved');
    expect(calls(api, '/v1/access')).toHaveLength(before);
  });
});
