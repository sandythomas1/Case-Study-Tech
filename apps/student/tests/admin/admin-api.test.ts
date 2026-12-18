import { decideAccess, listAccessRequests, parseQueuePage, type AdminSession } from '../../src/admin/api';
import { SignInChanged } from '../../src/auth/session';
import { ApiError } from '../../src/auth/transport';

// #76 · the admin API client (#73 contract). All names and emails are synthetic.
const item = (overrides: Record<string, unknown> = {}) => ({
  uid: 'uid-maria',
  display_name: 'Maria L.',
  email: 'maria.l@example.com',
  state: 'pending',
  requested_at: '2026-12-18T14:05:00Z',
  decided_at: null,
  version: 1,
  ...overrides,
});

function fakeSession(answer: (path: string, method?: string, body?: unknown) => unknown) {
  const adminRequest = jest.fn(async (path: string, method?: 'GET' | 'POST', body?: unknown) => answer(path, method, body));
  return { session: { adminRequest } as AdminSession, adminRequest };
}

describe('listing access requests', () => {
  it('asks for one filter, 25 at a time, with only state, limit and cursor in the address', async () => {
    const { session, adminRequest } = fakeSession(() => ({ requests: [item()], next_cursor: 'eyJzdGF0ZSI6InBlbmRpbmcifQ' }));
    await expect(listAccessRequests(session, 'pending')).resolves.toEqual({
      kind: 'loaded',
      requests: [{ uid: 'uid-maria', name: 'Maria L.', email: 'maria.l@example.com', state: 'pending', requestedAt: '2026-12-18T14:05:00Z', version: 1 }],
      nextCursor: 'eyJzdGF0ZSI6InBlbmRpbmcifQ',
    });
    await listAccessRequests(session, 'denied', { cursor: 'abc_-123' });
    await listAccessRequests(session, 'all', { limit: 1 });
    expect(adminRequest.mock.calls.map(([path]) => path)).toEqual([
      '/v1/admin/access-requests?state=pending&limit=25',
      '/v1/admin/access-requests?state=denied&limit=25&cursor=abc_-123',
      '/v1/admin/access-requests?state=all&limit=1',
    ]);
    expect(adminRequest.mock.calls.every(([, method]) => method === undefined || method === 'GET')).toBe(true);
  });

  it('never sends a cursor that is not opaque cursor text', async () => {
    const { session, adminRequest } = fakeSession(() => ({ requests: [], next_cursor: null }));
    await expect(listAccessRequests(session, 'pending', { cursor: 'a&state=all' })).resolves.toEqual({ kind: 'failed' });
    expect(adminRequest).not.toHaveBeenCalled();
  });

  it('copies only the fields the screen shows', () => {
    const page = parseQueuePage({ requests: [item({ decided_at: '2026-12-18T15:00:00Z', decisions: [{ by: 'uid-x' }], extra: 'x' })], next_cursor: null });
    expect(page?.requests[0]).toEqual({
      uid: 'uid-maria',
      name: 'Maria L.',
      email: 'maria.l@example.com',
      state: 'pending',
      requestedAt: '2026-12-18T14:05:00Z',
      version: 1,
    });
    expect(page?.nextCursor).toBeUndefined();
  });

  it('keeps an empty name and an unreadable time, which the screen words itself', () => {
    const page = parseQueuePage({ requests: [item({ display_name: '', requested_at: 'yesterday' })], next_cursor: null });
    expect(page?.requests[0]).toMatchObject({ name: '', requestedAt: undefined });
  });

  it.each([
    ['no requests list', { next_cursor: null }],
    ['no next_cursor', { requests: [] }],
    ['a list body', [item()]],
    ['a bad uid', { requests: [item({ uid: '../x' })], next_cursor: null }],
    ['a missing email', { requests: [item({ email: '' })], next_cursor: null }],
    ['an unknown state', { requests: [item({ state: 'revoked' })], next_cursor: null }],
    ['a version of 0', { requests: [item({ version: 0 })], next_cursor: null }],
    ['a fractional version', { requests: [item({ version: 1.5 })], next_cursor: null }],
    ['a name that is not text', { requests: [item({ display_name: null })], next_cursor: null }],
    ['a repeated uid', { requests: [item(), item()], next_cursor: null }],
    ['a cursor that is not cursor text', { requests: [], next_cursor: 'a b' }],
  ])('refuses a page with %s', (_, body) => {
    expect(parseQueuePage(body)).toBeUndefined();
  });

  it.each([
    [new ApiError(403, 'not_authorized'), 'notAdmin'],
    [new ApiError(401), 'left'],
    [new ApiError(403, 'account_deletion_pending'), 'left'],
    [new SignInChanged(), 'left'],
    [new ApiError(503), 'failed'],
    [new ApiError(400), 'failed'],
    [new ApiError(403), 'failed'],
    [new TypeError('Network request failed'), 'failed'],
  ])('reads %p as %s', async (error, kind) => {
    const { session } = fakeSession(() => {
      throw error;
    });
    await expect(listAccessRequests(session, 'pending')).resolves.toEqual({ kind });
  });

  it('reads an answer it cannot parse as a failed load', async () => {
    const { session } = fakeSession(() => ({ requests: 'nope' }));
    await expect(listAccessRequests(session, 'pending')).resolves.toEqual({ kind: 'failed' });
  });
});

describe('deciding an access request', () => {
  const decision = { uid: 'uid-maria', action: 'approve', version: 4 } as const;

  it('sends the uid, the action and the version once, and reads the new status and version', async () => {
    const { session, adminRequest } = fakeSession(() => ({ uid: 'uid-maria', state: 'approved', version: 5, decided_at: '2026-12-18T15:00:00Z' }));
    await expect(decideAccess(session, decision)).resolves.toEqual({ kind: 'decided', state: 'approved', version: 5 });
    expect(adminRequest.mock.calls).toEqual([['/v1/admin/access-decisions', 'POST', { uid: 'uid-maria', action: 'approve', version: 4 }]]);
  });

  it.each([
    ['deny', 'denied'],
    ['revoke', 'denied'],
  ] as const)('reads a %s as %s', async (action, state) => {
    const { session } = fakeSession(() => ({ uid: 'uid-maria', state, version: 5 }));
    await expect(decideAccess(session, { ...decision, action })).resolves.toEqual({ kind: 'decided', state, version: 5 });
  });

  it.each([
    [new ApiError(409, 'version_conflict'), 'conflict'],
    [new ApiError(409, 'invalid_transition'), 'conflict'],
    [new ApiError(409, 'account_deletion_pending'), 'beingDeleted'],
    [new ApiError(404, 'access_request_not_found'), 'notFound'],
    [new ApiError(400), 'rejected'],
    [new ApiError(403, 'not_authorized'), 'notAdmin'],
    [new ApiError(401), 'left'],
    [new ApiError(403, 'account_deletion_pending'), 'left'],
    [new SignInChanged(), 'left'],
    [new TypeError('Network request failed'), 'uncertain'],
    [new DOMException('The operation timed out.', 'TimeoutError'), 'uncertain'],
    [new ApiError(500), 'uncertain'],
    [new ApiError(502), 'uncertain'],
    [new ApiError(503), 'uncertain'],
    [new ApiError(504), 'uncertain'],
    [new ApiError(409), 'uncertain'],
    [new ApiError(404), 'uncertain'],
    [new ApiError(403), 'uncertain'],
  ])('reads %p as %s, and sends it only once', async (error, kind) => {
    const { session, adminRequest } = fakeSession(() => {
      throw error;
    });
    await expect(decideAccess(session, decision)).resolves.toEqual({ kind });
    expect(adminRequest).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['another uid', { uid: 'uid-other', state: 'approved', version: 5 }],
    ['a state the action cannot give', { uid: 'uid-maria', state: 'denied', version: 5 }],
    ['an unknown state', { uid: 'uid-maria', state: 'revoked', version: 5 }],
    ['no version', { uid: 'uid-maria', state: 'approved' }],
    ['an empty body', null],
  ])('never claims success for a 200 with %s', async (_, body) => {
    const { session, adminRequest } = fakeSession(() => body);
    await expect(decideAccess(session, decision)).resolves.toEqual({ kind: 'uncertain' });
    expect(adminRequest).toHaveBeenCalledTimes(1);
  });
});
