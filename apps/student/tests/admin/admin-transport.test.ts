import { ApiError, createTransport } from '../../src/auth/transport';
import { isAccessRefused, isNotAuthorized } from '../../src/auth/errors';

// #76 · the admin routes' own closed list of error codes (#73 contract). All data is synthetic.
const listRoute = '/v1/admin/access-requests?state=pending&limit=25';
const decideRoute = '/v1/admin/access-decisions';

const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
});

function failWith(status: number, body: unknown) {
  const json = jest.fn(async () => body);
  global.fetch = jest.fn(async () => ({ ok: false, status, json }) as unknown as Response) as unknown as typeof fetch;
  return json;
}

const errorFrom = (path: string, method: 'GET' | 'POST' = 'GET') =>
  createTransport('https://accounts.example.test')(path, method, undefined, 'id-token').catch((e: unknown) => e);

describe('admin route codes', () => {
  it.each([
    [listRoute, 'GET', 403, 'not_authorized'],
    [decideRoute, 'POST', 403, 'not_authorized'],
    [decideRoute, 'POST', 403, 'account_deletion_pending'],
    [decideRoute, 'POST', 404, 'access_request_not_found'],
    [decideRoute, 'POST', 409, 'version_conflict'],
    [decideRoute, 'POST', 409, 'invalid_transition'],
    [decideRoute, 'POST', 409, 'account_deletion_pending'],
  ] as const)('recognizes %s %s HTTP %i %s', async (path, method, status, code) => {
    failWith(status, { detail: code });
    const error = await errorFrom(path, method);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status, code });
    expect(Object.keys(error as object).sort()).toEqual(['code', 'status']);
  });

  it.each([
    [404, 'version_conflict'],
    [409, 'access_request_not_found'],
    [409, 'not_authorized'],
    [403, 'version_conflict'],
    [409, 'VERSION_CONFLICT'],
    [409, 'version_conflict '],
    [404, 'Not Found'],
  ])('ignores HTTP %i with %s, a code that status never carries', async (status, code) => {
    failWith(status, { detail: code });
    expect(await errorFrom(decideRoute, 'POST')).toMatchObject({ status, code: undefined });
  });

  it.each([400, 401, 500, 502, 503, 504])('never reads the body of an HTTP %i on an admin route', async (status) => {
    const json = failWith(status, { detail: 'version_conflict' });
    expect(await errorFrom(decideRoute, 'POST')).toMatchObject({ status, code: undefined });
    expect(json).not.toHaveBeenCalled();
  });

  it.each(['/v1/access', '/v1/scores', '/v1/sessions/turns', '/v1/adminx/access-decisions', '/v1/admin/../scores', '/v1/admin/other'])(
    'reads no admin code on %s',
    async (path) => {
      failWith(403, { detail: 'not_authorized' });
      expect(await errorFrom(path, 'POST')).toMatchObject({ status: 403, code: undefined });
      const json = failWith(409, { detail: 'version_conflict' });
      expect(await errorFrom(path, 'POST')).toMatchObject({ status: 409, code: undefined });
      if (!path.startsWith('/v1/sessions')) expect(json).not.toHaveBeenCalled();
    },
  );
});

describe('not being the admin is never an access refusal', () => {
  it('reads not_authorized as not the admin, and never as a student refusal', () => {
    const notAdmin = new ApiError(403, 'not_authorized');
    expect(isNotAuthorized(notAdmin)).toBe(true);
    expect(isAccessRefused(notAdmin)).toBe(false);
  });

  it.each([
    new ApiError(403),
    new ApiError(401),
    new ApiError(409, 'version_conflict'),
    new ApiError(403, 'access_not_approved'),
    new Error('not_authorized'),
  ])('does not read %p as not the admin', (error) => {
    expect(isNotAuthorized(error)).toBe(false);
  });
});
