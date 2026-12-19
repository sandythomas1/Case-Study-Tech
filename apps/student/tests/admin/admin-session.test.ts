import { AccessUnavailable, Session, SignInChanged, type TokenStore, type Transport } from '../../src/auth/session';
import { ApiError } from '../../src/auth/transport';

// #76 · the admin path: it sends the token in any access state, and only to an admin route.
const beingDeleted = "This account is being deleted, so you can't sign in to it.";
const expired = 'Your sign-in expired. Please sign in again.';
const listPath = '/v1/admin/access-requests?state=pending&limit=1';

function setup(access = 'missing') {
  let saved: string | null = null;
  const store: TokenStore = {
    read: async () => saved,
    write: async (value) => {
      saved = value;
    },
    clear: async () => {
      saved = null;
    },
  };
  const api = jest.fn<Promise<unknown>, Parameters<Transport>>(async (path) => {
    if (path === '/v1/access') return { state: access };
    if (path === '/v1/auth/google' || path === '/v1/auth/refresh')
      return { id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 };
    if (path.startsWith('/v1/admin/')) return { requests: [], next_cursor: null };
    throw new ApiError(404);
  });
  return { session: new Session(api, store), api };
}

const calls = (api: jest.Mock, prefix: string) => api.mock.calls.filter(([path]) => String(path).startsWith(prefix));
const flush = () => new Promise((resolve) => setImmediate(resolve));

afterEach(() => {
  jest.restoreAllMocks();
});

describe('admin requests', () => {
  it.each(['missing', 'pending', 'denied', 'approved'])('sends the token while access is %s', async (access) => {
    const { session, api } = setup(access);
    await session.signIn('credential');
    await expect(session.adminRequest(listPath)).resolves.toEqual({ requests: [], next_cursor: null });
    expect(calls(api, '/v1/admin/')).toEqual([[listPath, 'GET', undefined, 'id-token']]);
  });

  it('sends a decision body once, as given', async () => {
    const { session, api } = setup();
    await session.signIn('credential');
    const body = { uid: 'uid-a', action: 'approve', version: 3 };
    await session.adminRequest('/v1/admin/access-decisions', 'POST', body);
    expect(calls(api, '/v1/admin/')).toEqual([['/v1/admin/access-decisions', 'POST', body, 'id-token']]);
  });

  it.each(['/v1/scores', '/v1/sessions', '/v1/access', '/v1/administrator', 'https://elsewhere.example.test/v1/admin/x',
    // fetch resolves dot segments, plain or encoded, so these would reach a student route.
    '/v1/admin/../scores', '/v1/admin/%2e%2e/scores', '/v1/admin/%2E%2E/sessions', '/v1/admin/.%2e/scores',
    '/v1/admin/access-requests/../../scores', '/v1/admin/access-requests/%2e%2e/%2e%2e/scores?state=pending',
    '/v1/admin\\..\\scores', '/v1/admin/access-requests/', '/v1/admin/access-requests#x', '/v1/admin/', '/v1/admin/other'])(
    'refuses to send %s, which is not an admin route',
    async (path) => {
      const { session, api } = setup('approved');
      await session.signIn('credential');
      const before = api.mock.calls.length;
      await expect(session.adminRequest(path)).rejects.toThrow('Not an admin route');
      expect(api.mock.calls.length).toBe(before);
    },
  );

  it('sends nothing when signed out', async () => {
    const { session, api } = setup();
    await expect(session.adminRequest(listPath)).rejects.toBeInstanceOf(SignInChanged);
    expect(calls(api, '/v1/admin/')).toHaveLength(0);
  });

  it('drops an answer that arrives after the account changed', async () => {
    const { session, api } = setup();
    await session.signIn('account-a');
    let release: (value: unknown) => void = () => undefined;
    const original = api.getMockImplementation();
    api.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
    const late = session.adminRequest(listPath);
    await flush();
    api.mockImplementation(original!);
    await session.signOut();
    await session.signIn('account-b');
    release({ requests: [{ uid: 'uid-a' }], next_cursor: null });
    await expect(late).rejects.toBeInstanceOf(SignInChanged);
  });

  it('ends the sign-in on a 401', async () => {
    const { session, api } = setup();
    await session.signIn('credential');
    api.mockImplementationOnce(async () => {
      throw new ApiError(401);
    });
    await expect(session.adminRequest(listPath)).rejects.toMatchObject({ status: 401 });
    expect(session.state).toEqual({ status: 'anonymous', notice: expired });
  });

  it("ends the sign-in when the admin's own deletion is pending", async () => {
    const { session, api } = setup();
    await session.signIn('credential');
    api.mockImplementationOnce(async () => {
      throw new ApiError(403, 'account_deletion_pending');
    });
    await expect(session.adminRequest(listPath)).rejects.toMatchObject({ status: 403 });
    expect(session.state).toEqual({ status: 'error', error: beingDeleted });
  });

  it.each([
    new ApiError(403, 'not_authorized'),
    new ApiError(409, 'account_deletion_pending'),
    new ApiError(409, 'version_conflict'),
    new ApiError(503),
  ])('keeps the sign-in and the access state on %p', async (error) => {
    const { session, api } = setup('approved');
    await session.signIn('credential');
    const before = calls(api, '/v1/access').length;
    api.mockImplementationOnce(async () => {
      throw error;
    });
    await expect(session.adminRequest('/v1/admin/access-decisions', 'POST', {})).rejects.toBe(error);
    await flush();
    expect(session.state).toMatchObject({ status: 'authenticated', access: 'approved' });
    expect(calls(api, '/v1/access')).toHaveLength(before);
  });

  it('leaves the approval check on protected requests unchanged', async () => {
    const { session, api } = setup('pending');
    await session.signIn('credential');
    await expect(session.protectedRequest('/v1/scores')).rejects.toBeInstanceOf(AccessUnavailable);
    expect(calls(api, '/v1/scores')).toHaveLength(0);
  });
});
