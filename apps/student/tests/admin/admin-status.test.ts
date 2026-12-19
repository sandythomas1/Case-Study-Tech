import { AdminStatus } from '../../src/admin/adminStatus';
import { Session, type TokenStore, type Transport } from '../../src/auth/session';
import { ApiError } from '../../src/auth/transport';

// #76 · the admin check: one list call, held in memory for the signed-in account only.
const checkPath = '/v1/admin/access-requests?state=pending&limit=1';

function setup() {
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
  let admin: () => unknown = () => ({ requests: [], next_cursor: null });
  const api = jest.fn<Promise<unknown>, Parameters<Transport>>(async (path) => {
    if (path === '/v1/access') return { state: 'missing' };
    if (path === '/v1/auth/google' || path === '/v1/auth/refresh')
      return { id_token: 'id-token', refresh_token: 'refresh-token', expires_in: 3600 };
    if (path.startsWith('/v1/admin/')) return admin();
    throw new ApiError(404);
  });
  const session = new Session(api, store);
  return {
    session,
    api,
    status: new AdminStatus(session),
    answerAdmin(next: () => unknown) {
      admin = next;
    },
  };
}

const adminCalls = (api: jest.Mock) => api.mock.calls.filter(([path]) => String(path).startsWith('/v1/admin/'));
const notAdmin = () => {
  throw new ApiError(403, 'not_authorized');
};

describe('the admin check', () => {
  it('is unknown, and sends nothing, while signed out', async () => {
    const { status, api } = setup();
    expect(status.current()).toBe('unknown');
    await expect(status.check()).resolves.toBe('unknown');
    expect(adminCalls(api)).toHaveLength(0);
  });

  it('asks once with the smallest pending list, and remembers the answer for this account', async () => {
    const { session, status, api } = setup();
    await session.signIn('credential');
    const results = await Promise.all([status.check(), status.check()]);
    expect(results).toEqual(['admin', 'admin']);
    await status.check();
    expect(adminCalls(api)).toEqual([[checkPath, 'GET', undefined, 'id-token']]);
    expect(status.current()).toBe('admin');
  });

  it('remembers a 403 not_authorized as not the admin', async () => {
    const { session, status, answerAdmin } = setup();
    answerAdmin(notAdmin);
    await session.signIn('credential');
    await expect(status.check()).resolves.toBe('notAdmin');
    expect(status.current()).toBe('notAdmin');
  });

  it('stays unknown after a failed check, and asks again next time', async () => {
    const { session, status, api, answerAdmin } = setup();
    answerAdmin(() => {
      throw new ApiError(503);
    });
    await session.signIn('credential');
    await expect(status.check()).resolves.toBe('unknown');
    answerAdmin(() => ({ requests: [], next_cursor: null }));
    await expect(status.check()).resolves.toBe('admin');
    expect(adminCalls(api)).toHaveLength(2);
  });

  it('forgets the answer on sign-out and tells listeners', async () => {
    const { session, status } = setup();
    await session.signIn('credential');
    await status.check();
    const listener = jest.fn();
    status.subscribe(listener);
    await session.signOut();
    expect(status.current()).toBe('unknown');
    expect(listener).toHaveBeenCalled();
  });

  it('never carries an answer over to another account', async () => {
    const { session, status, api, answerAdmin } = setup();
    await session.signIn('account-a');
    await status.check();
    await session.signIn('account-b');
    expect(status.current()).toBe('unknown');
    answerAdmin(notAdmin);
    await expect(status.check()).resolves.toBe('notAdmin');
    expect(adminCalls(api)).toHaveLength(2);
  });

  it('drops a check answer that arrives after the account changed', async () => {
    const { session, status, api } = setup();
    await session.signIn('account-a');
    let release: (value: unknown) => void = () => undefined;
    const original = api.getMockImplementation()!;
    api.mockImplementation((path, ...rest) =>
      String(path).startsWith('/v1/admin/') ? new Promise((resolve) => (release = resolve)) : original(path, ...rest),
    );
    const late = status.check();
    await new Promise((resolve) => setImmediate(resolve));
    api.mockImplementation(original);
    await session.signIn('account-b');
    release({ requests: [], next_cursor: null });
    await expect(late).resolves.toBe('unknown');
    expect(status.current()).toBe('unknown');
  });

  it('forgets the admin at once on a 403 not_authorized from any admin call', async () => {
    const { session, status, answerAdmin } = setup();
    await session.signIn('credential');
    await status.check();
    const listener = jest.fn();
    status.subscribe(listener);
    answerAdmin(notAdmin);
    await expect(status.decide({ uid: 'uid-a', action: 'approve', version: 1 })).resolves.toEqual({ kind: 'notAdmin' });
    expect(status.current()).toBe('notAdmin');
    expect(listener).toHaveBeenCalled();
  });

  it('stays not the admin when a list sent before the 403 answers 200 after it', async () => {
    const { session, status, answerAdmin } = setup();
    await session.signIn('credential');
    let release: (value: unknown) => void = () => undefined;
    answerAdmin(() => new Promise((resolve) => (release = resolve)));
    const early = status.list('pending');
    await new Promise((resolve) => setImmediate(resolve));
    answerAdmin(notAdmin);
    await status.decide({ uid: 'uid-a', action: 'approve', version: 1 });
    release({ requests: [], next_cursor: null });
    await early;
    expect(status.current()).toBe('notAdmin');
    // A list sent after the 403 is newer than it, so it counts.
    answerAdmin(() => ({ requests: [], next_cursor: null }));
    await status.list('pending');
    expect(status.current()).toBe('admin');
  });

  it('learns the admin from any list that answers 200', async () => {
    const { session, status, answerAdmin } = setup();
    answerAdmin(notAdmin);
    await session.signIn('credential');
    await status.check();
    answerAdmin(() => ({ requests: [], next_cursor: null }));
    await expect(status.list('approved')).resolves.toMatchObject({ kind: 'loaded' });
    expect(status.current()).toBe('admin');
  });

  it('keeps nothing about the requests themselves', async () => {
    const { session, status, answerAdmin } = setup();
    answerAdmin(() => ({
      requests: [{ uid: 'uid-maria', display_name: 'Maria L.', email: 'maria.l@example.com', state: 'pending', requested_at: '2026-12-18T14:05:00Z', decided_at: null, version: 1 }],
      next_cursor: null,
    }));
    await session.signIn('credential');
    await status.check();
    await status.list('pending');
    expect(JSON.stringify(status)).not.toMatch(/maria|example\.com/i);
  });
});
