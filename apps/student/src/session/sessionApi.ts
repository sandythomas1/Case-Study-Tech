import { ApiError } from '../auth/errors';
import { handedOff, type ProtectedSession } from '../auth/handedOff';
import type { ScenarioId } from '../library/scenarios';

// The client for a text practice session on the session service (#31). The signed `state` the
// server returns is the whole conversation: it is passed back on every call and held only in the
// screen's memory (R5, DAT-1). Nothing here logs, stores or tracks it.

// The server spends up to 20 seconds on a turn (conduct check plus persona reply), so a turn waits longer than the default 15.
export const TURN_TIMEOUT_MS = 25_000;
// Ending a session now grades it (#68), and the gateway waits up to 190 seconds for that, so the end
// waits a little longer than the gateway. An end is never sent again on its own: the server claims
// the session before grading, so a second end could only ever be told the session already ended.
export const END_TIMEOUT_MS = 200_000;

// Transcript storage D4 requires a per-session "don't save" notice before a transcript may be
// saved. That notice has no owner Issue yet, so every session is started with saving off (R1).
const SAVE_TRANSCRIPT = false;

export type EndedBy = 'student' | 'time_limit';
// Why the session went unscored. `already_ended`: an earlier end or a conduct ending already closed
// it, so it is never graded (#68, R3). `grading_failed`: it was sent for grading and no report came
// back (R7). `unknown` stands for a reason this version doesn't know yet: the session still ended
// unscored, so the screen says so in general words.
export type EndReason = 'grading_unavailable' | 'empty_session' | 'not_gradable' | 'already_ended' | 'grading_failed' | 'unknown';
const knownReasons = ['grading_unavailable', 'empty_session', 'not_gradable', 'already_ended', 'grading_failed'] as const;

// `left` in every result means the sign-in or access screens took over (an expired sign-in, an
// account being deleted, or access no longer approved). The session moves the student on.
export type SessionStart =
  | { kind: 'started'; state: string; timeLimitMs: number; remainingMs: number }
  | { kind: 'unavailable' }
  | { kind: 'opt-in' }
  | { kind: 'failed' }
  | { kind: 'left' };

// `lost`: the held state can't be used again, so the caller drops it and the attempt is unscored.
// `retryable`: nothing changed on the server; the same text can be sent again with the same state.
// `warning`: the safeguards warned about this turn's language, and the session carries on (#33,
// SAF-2). `conduct-ended`: the safeguards ended the session on this turn. It comes with no reply and
// no state, so the attempt can neither continue nor be ended and graded (SAF-1, SAF-2).
export type TurnResult =
  | { kind: 'reply'; reply: string; state: string; remainingMs: number; warning: boolean }
  | { kind: 'conduct-ended' }
  | { kind: 'time-up' }
  | { kind: 'lost' }
  | { kind: 'turn-limit' }
  | { kind: 'rejected' }
  | { kind: 'retryable' }
  | { kind: 'left' };

// `reported`: the session was graded and `document` is the feedback report exactly as it arrived.
// Only the report screen's reader judges it (#38), so it stays `unknown` until then (#68, R5).
// `failed` keeps the state, so ending can be tried again. `lost` means it can't be ended.
export type EndResult =
  | { kind: 'reported'; document: unknown }
  | { kind: 'ended'; endedBy: EndedBy; reason: EndReason }
  | { kind: 'lost' }
  | { kind: 'failed' }
  | { kind: 'left' };

type Fields = Record<string, unknown>;

// `body` as a record with exactly `keys` as its own keys, or undefined.
export function exactly(body: unknown, keys: readonly string[]): Fields | undefined {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return undefined;
  const own = Object.keys(body);
  if (own.length !== keys.length || !keys.every((key) => own.includes(key))) return undefined;
  return body as Fields;
}

export const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

export const isMilliseconds = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export const oneOf = <T extends string>(allowed: readonly T[], value: unknown): T | undefined =>
  allowed.find((known) => known === value);

function parseStarted(body: unknown): SessionStart | undefined {
  const fields = exactly(body, ['session_id', 'state', 'time_limit_ms', 'remaining_ms']);
  if (!fields) return undefined;
  const { session_id: sessionId, state, time_limit_ms: limit, remaining_ms: remaining } = fields;
  if (!isText(sessionId) || !isText(state) || !isMilliseconds(limit) || limit === 0) return undefined;
  if (!isMilliseconds(remaining) || remaining > limit) return undefined;
  return { kind: 'started', state, timeLimitMs: limit, remainingMs: remaining };
}

// A turn's outcome. An unknown `conduct`, or a reply and state that don't match it, is a malformed
// answer like any other.
function parseTurn(body: unknown): TurnResult | undefined {
  const fields = exactly(body, ['reply', 'state', 'remaining_ms', 'conduct']);
  if (!fields) return undefined;
  const { reply, state, remaining_ms: remaining } = fields;
  const conduct = oneOf(['none', 'warning', 'ended'] as const, fields.conduct);
  if (conduct === 'ended')
    return reply === null && state === null && remaining === null ? { kind: 'conduct-ended' } : undefined;
  if (!conduct || !isText(reply) || !isText(state) || !isMilliseconds(remaining)) return undefined;
  return { kind: 'reply', reply, state, remainingMs: remaining, warning: conduct === 'warning' };
}

const endedBy = (fields: Fields) => oneOf<EndedBy>(['student', 'time_limit'], fields.ended_by);

// A graded end carries the report; an unscored one carries why. Anything else is malformed.
function parseEnded(body: unknown): EndResult | undefined {
  const reported = exactly(body, ['outcome', 'ended_by', 'report']);
  if (reported) return reported.outcome === 'report' && endedBy(reported) ? { kind: 'reported', document: reported.report } : undefined;
  const fields = exactly(body, ['outcome', 'reason', 'ended_by']);
  if (!fields || fields.outcome !== 'unscored') return undefined;
  const by = endedBy(fields);
  if (!isText(fields.reason) || !by) return undefined;
  return { kind: 'ended', endedBy: by, reason: oneOf(knownReasons, fields.reason) ?? 'unknown' };
}

export const failedWith = (error: unknown, status: number, code?: string) =>
  error instanceof ApiError && error.status === status && (code === undefined || error.code === code);

// The signed state can no longer be used: forged, foreign or rebound (`state_invalid`), or past the
// end grace (`session_expired`, which lifecycle.py raises only once the time limit plus 60 s has
// passed, so it is never a time-up the server would still record).
const stateUnusable = (error: unknown) =>
  failedWith(error, 409, 'state_invalid') || failedWith(error, 409, 'session_expired');

function startFailure(error: unknown): SessionStart {
  if (failedWith(error, 404, 'scenario_unavailable')) return { kind: 'unavailable' };
  if (failedWith(error, 403, 'opt_in_required')) return { kind: 'opt-in' };
  return { kind: 'failed' };
}

export function turnFailure(error: unknown): Exclude<TurnResult, { kind: 'reply' }> {
  if (failedWith(error, 409, 'session_time_limit')) return { kind: 'time-up' };
  if (failedWith(error, 409, 'turn_limit_reached')) return { kind: 'turn-limit' };
  // The persona failed, and the server signs no state for a failed turn (#31 owner decision).
  if (stateUnusable(error) || failedWith(error, 503, 'persona_unavailable')) return { kind: 'lost' };
  // The safeguard check failed before the turn reached the client, and the server kept nothing, so
  // the same text can go again with the same state (#33, owner decision 2026-12-10).
  if (failedWith(error, 503, 'conduct_unavailable')) return { kind: 'retryable' };
  // The server refused this text; sending it again would be refused again.
  if (failedWith(error, 400) || failedWith(error, 413)) return { kind: 'rejected' };
  return { kind: 'retryable' };
}

function endFailure(error: unknown): EndResult {
  return stateUnusable(error) ? { kind: 'lost' } : { kind: 'failed' };
}

// Calls `path` and reads the answer with `parse`. Never throws. Also the speech bench's one way to
// call its routes (#20).
export async function call<T extends { kind: string }>(
  session: ProtectedSession,
  request: { path: string; body: unknown; timeoutMs?: number },
  parse: (body: unknown) => T | undefined,
  onFailure: (error: unknown) => T,
  malformed: T,
): Promise<T | { kind: 'left' }> {
  let body: unknown;
  try {
    body =
      request.timeoutMs === undefined
        ? await session.protectedRequest(request.path, 'POST', request.body)
        : await session.protectedRequest(request.path, 'POST', request.body, { timeoutMs: request.timeoutMs });
  } catch (error) {
    return handedOff(error, session) ? { kind: 'left' } : onFailure(error);
  }
  return parse(body) ?? malformed;
}

// Starts a text session for `scenarioId` with this visit's opt-in. The server checks both (SES-2).
export function startSession(
  session: ProtectedSession,
  request: Readonly<{ scenarioId: ScenarioId; optedIn: boolean }>,
): Promise<SessionStart> {
  const body = {
    scenario_id: request.scenarioId,
    crisis_opt_in: request.optedIn,
    save_transcript: SAVE_TRANSCRIPT,
    modality: 'text',
  };
  return call(session, { path: '/v1/sessions', body }, parseStarted, startFailure, { kind: 'failed' });
}

// Sends the student's `text` with the held `state`. A malformed reply changed nothing the app
// holds, so it is worth retrying with the same state.
export function sendTurn(session: ProtectedSession, state: string, text: string): Promise<TurnResult> {
  return call(
    session,
    { path: '/v1/sessions/turns', body: { state, text }, timeoutMs: TURN_TIMEOUT_MS },
    parseTurn,
    turnFailure,
    { kind: 'retryable' },
  );
}

// Ends the session with the held `state`: graded with a report, or unscored with a reason (#68).
// A malformed answer is `failed`, so the student may try the end again; the server then says the
// session already ended rather than grading it twice.
export function endSession(session: ProtectedSession, state: string): Promise<EndResult> {
  return call(
    session,
    { path: '/v1/sessions/end', body: { state }, timeoutMs: END_TIMEOUT_MS },
    parseEnded,
    endFailure,
    { kind: 'failed' },
  );
}
