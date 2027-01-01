import { adminRoutes } from '../auth/adminRoutes';
import { isDeletionPending, isNotAuthorized, isUnauthorized, ApiError } from '../auth/errors';
import { SignInChanged, type Session } from '../auth/session';

// The admin access-request routes (#73, services/accounts/README.md). The address carries only the
// filter, the page size and the server's cursor, never a name or email (R9). The app never reads
// the cursor, but it does contain the uid of a request.
// Names and emails live only in the returned values, in memory, and are never logged or stored.

export type AdminSession = Pick<Session, 'adminRequest'>;

export const requestStates = ['pending', 'approved', 'denied'] as const;
export type RequestState = (typeof requestStates)[number];
export const queueFilters = ['pending', 'approved', 'denied', 'all'] as const;
export type QueueFilter = (typeof queueFilters)[number];
export type DecisionAction = 'approve' | 'deny' | 'revoke';

export const PAGE_SIZE = 25;

// One access request, as the screen shows it. `requestedAt` is the server's UTC text, or undefined
// when it can't be read (the screen says "Time not available").
export type AccessRequestItem = {
  uid: string;
  name: string;
  email: string;
  state: RequestState;
  requestedAt?: string;
  version: number;
};

export type QueuePage = { requests: AccessRequestItem[]; nextCursor?: string };

// `left`: the sign-in ended or changed, and the session already took the app to Sign in.
export type ListOutcome = ({ kind: 'loaded' } & QueuePage) | { kind: 'notAdmin' } | { kind: 'failed' } | { kind: 'left' };

export type Decision = { uid: string; action: DecisionAction; version: number };

// `uncertain`: the decision may or may not have been saved (network, timeout, 5xx, an answer the
// app can't read). It claims neither, and is never resent (#73 review finding 6).
export type DecisionOutcome =
  | { kind: 'decided'; state: RequestState; version: number }
  | { kind: 'conflict' }
  | { kind: 'notFound' }
  | { kind: 'beingDeleted' }
  | { kind: 'rejected' }
  | { kind: 'uncertain' }
  | { kind: 'notAdmin' }
  | { kind: 'left' };

type Fields = Record<string, unknown>;
const isRecord = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);
const own = (record: Fields, key: string) => Object.prototype.hasOwnProperty.call(record, key);
const field = (record: Fields, key: string) => (own(record, key) ? record[key] : undefined);

const UID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const CURSOR = /^[A-Za-z0-9_-]{1,512}$/;
const MAX_VERSION = 2 ** 31 - 1;

const isVersion = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_VERSION;
const stateOf = (value: unknown) => requestStates.find((state) => state === value);

function parseItem(item: unknown): AccessRequestItem | undefined {
  if (!isRecord(item)) return undefined;
  const uid = field(item, 'uid');
  const name = field(item, 'display_name');
  const email = field(item, 'email');
  const state = stateOf(field(item, 'state'));
  const requestedAt = field(item, 'requested_at');
  const version = field(item, 'version');
  if (
    typeof uid !== 'string' || !UID.test(uid) ||
    typeof name !== 'string' ||
    typeof email !== 'string' || email.trim() === '' ||
    state === undefined ||
    !isVersion(version)
  )
    return undefined;
  return {
    uid,
    name,
    email,
    state,
    requestedAt: typeof requestedAt === 'string' && UTC_TIME.test(requestedAt) ? requestedAt : undefined,
    version,
  };
}

// One page of the queue, read strictly: one malformed item refuses the whole page, so the screen
// never shows part of a broken answer. Only the fields the screen shows are copied.
export function parseQueuePage(body: unknown): QueuePage | undefined {
  if (!isRecord(body) || !own(body, 'next_cursor')) return undefined;
  const requests = field(body, 'requests');
  const cursor = field(body, 'next_cursor');
  if (!Array.isArray(requests)) return undefined;
  if (cursor !== null && (typeof cursor !== 'string' || !CURSOR.test(cursor))) return undefined;
  const parsed: AccessRequestItem[] = [];
  for (const item of requests) {
    const request = parseItem(item);
    if (!request || parsed.some((seen) => seen.uid === request.uid)) return undefined;
    parsed.push(request);
  }
  return cursor === null ? { requests: parsed } : { requests: parsed, nextCursor: cursor };
}

// The sign-in ended (401, the admin's own pending deletion) or changed: the session acted already.
const leftSignIn = (error: unknown) => error instanceof SignInChanged || isUnauthorized(error) || isDeletionPending(error);

export async function listAccessRequests(
  session: AdminSession,
  filter: QueueFilter,
  options: { cursor?: string; limit?: number } = {},
): Promise<ListOutcome> {
  const { cursor, limit = PAGE_SIZE } = options;
  if (cursor !== undefined && !CURSOR.test(cursor)) return { kind: 'failed' };
  const path = `${adminRoutes.list}?state=${filter}&limit=${limit}${cursor === undefined ? '' : `&cursor=${cursor}`}`;
  let body: unknown;
  try {
    body = await session.adminRequest(path);
  } catch (error) {
    if (isNotAuthorized(error)) return { kind: 'notAdmin' };
    return leftSignIn(error) ? { kind: 'left' } : { kind: 'failed' };
  }
  const page = parseQueuePage(body);
  return page ? { kind: 'loaded', ...page } : { kind: 'failed' };
}

const expectedState: Record<DecisionAction, RequestState> = { approve: 'approved', deny: 'denied', revoke: 'denied' };

function failedDecision(error: unknown): DecisionOutcome {
  if (isNotAuthorized(error)) return { kind: 'notAdmin' };
  if (leftSignIn(error)) return { kind: 'left' };
  if (!(error instanceof ApiError)) return { kind: 'uncertain' };
  if (error.status === 400) return { kind: 'rejected' };
  if (error.status === 404 && error.code === 'access_request_not_found') return { kind: 'notFound' };
  if (error.status === 409 && (error.code === 'version_conflict' || error.code === 'invalid_transition')) return { kind: 'conflict' };
  if (error.status === 409 && error.code === 'account_deletion_pending') return { kind: 'beingDeleted' };
  return { kind: 'uncertain' };
}

// Sends one decision, once. Success is claimed only for an answer that names this request and
// the status the action gives; anything else is uncertain.
export async function decideAccess(session: AdminSession, decision: Decision): Promise<DecisionOutcome> {
  let body: unknown;
  try {
    body = await session.adminRequest(adminRoutes.decide, 'POST', {
      uid: decision.uid,
      action: decision.action,
      version: decision.version,
    });
  } catch (error) {
    return failedDecision(error);
  }
  if (!isRecord(body)) return { kind: 'uncertain' };
  const state = stateOf(field(body, 'state'));
  const version = field(body, 'version');
  if (field(body, 'uid') !== decision.uid || state !== expectedState[decision.action] || !isVersion(version))
    return { kind: 'uncertain' };
  return { kind: 'decided', state, version };
}
