import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { AccessUnavailable } from '../src/auth/session';
import { ApiError } from '../src/auth/transport';
import { END_TIMEOUT_MS, TURN_TIMEOUT_MS, endSession, sendTurn, startSession } from '../src/session/sessionApi';
import { callsTo, resetSession, respond, signInForTest, testApi, testSession } from './support/auth';

beforeEach(resetSession);

const started = { session_id: '0b6f3c2e-5d1a-4c7e-9f00-2a1b3c4d5e6f', state: 'signed-state-1', time_limit_ms: 600000, remaining_ms: 600000 };
const turned = { reply: 'I guess school has been a lot lately.', state: 'signed-state-2', remaining_ms: 512345, conduct: 'none' };
const ended = { outcome: 'unscored', reason: 'grading_unavailable', ended_by: 'student' };

// Answers `path` with `answer` (a body, or an error to throw); every other route as usual.
function answer(path: string, answer: unknown) {
  testApi.mockImplementation(async (called) => {
    if (called !== path) return respond(called);
    if (answer instanceof Error) throw answer;
    return answer;
  });
}

type Body = Record<string, unknown>;
const without = (body: Body, key: string) => Object.fromEntries(Object.entries(body).filter(([k]) => k !== key));
const withValue = (body: Body, key: string, value: unknown) => ({ ...body, [key]: value });

const network = new TypeError('Network request failed');
const timedOut = Object.assign(new Error('The operation timed out.'), { name: 'TimeoutError' });

describe('startSession', () => {
  const request = { scenarioId: 'routine_intake', optedIn: false } as const;

  it('starts a text session that never saves the transcript, through the approved session', async () => {
    await signInForTest('approved');
    answer('/v1/sessions', started);
    await expect(startSession(testSession, request)).resolves.toEqual({
      kind: 'started',
      state: 'signed-state-1',
      timeLimitMs: 600000,
      remainingMs: 600000,
    });
    expect(callsTo('/v1/sessions')).toEqual([
      [
        '/v1/sessions',
        'POST',
        { scenario_id: 'routine_intake', crisis_opt_in: false, save_transcript: false, modality: 'text' },
        'test-id-token',
      ],
    ]);
  });

  it("sends this visit's opt-in", async () => {
    await signInForTest('approved');
    answer('/v1/sessions', started);
    await startSession(testSession, { scenarioId: 'crisis_risk', optedIn: true });
    expect(callsTo('/v1/sessions')[0][2]).toEqual({
      scenario_id: 'crisis_risk',
      crisis_opt_in: true,
      save_transcript: false,
      modality: 'text',
    });
  });

  it('sends nothing unless access is approved', async () => {
    await signInForTest('pending');
    await expect(startSession(testSession, request)).resolves.toEqual({ kind: 'left' });
    expect(callsTo('/v1/sessions')).toHaveLength(0);
  });

  it.each([
    ['a scenario that is not available', new ApiError(404, 'scenario_unavailable'), 'unavailable'],
    ['a missing opt-in', new ApiError(403, 'opt_in_required'), 'opt-in'],
    ['a 404 without its code', new ApiError(404), 'failed'],
    ['a 403 without a known code', new ApiError(403), 'failed'],
    ['a rejected request', new ApiError(400, 'invalid_request'), 'failed'],
    ['a server error', new ApiError(500), 'failed'],
    ['an unavailable service', new ApiError(503), 'failed'],
    ['a network failure', network, 'failed'],
    ['a timeout', timedOut, 'failed'],
  ])('maps %s to %s', async (_label, error, kind) => {
    await signInForTest('approved');
    answer('/v1/sessions', error);
    await expect(startSession(testSession, request)).resolves.toEqual({ kind });
    expect(testSession.state).toMatchObject({ status: 'authenticated', access: 'approved' });
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a list', [started]],
    ['a string', 'signed-state-1'],
    ['an empty state', withValue(started, 'state', '')],
    ['a numeric state', withValue(started, 'state', 7)],
    ['a missing state', without(started, 'state')],
    ['a missing session id', without(started, 'session_id')],
    ['an empty session id', withValue(started, 'session_id', '')],
    ['a missing time limit', without(started, 'time_limit_ms')],
    ['a zero time limit', withValue(started, 'time_limit_ms', 0)],
    ['a missing remaining time', without(started, 'remaining_ms')],
    ['a negative remaining time', withValue(started, 'remaining_ms', -1)],
    ['a fractional remaining time', withValue(started, 'remaining_ms', 1.5)],
    ['a remaining time as text', withValue(started, 'remaining_ms', '600000')],
    ['an infinite remaining time', withValue(started, 'remaining_ms', Number.POSITIVE_INFINITY)],
    ['a remaining time past the limit', withValue(started, 'remaining_ms', 600001)],
    ['an extra key', withValue(started, 'transcript', [])],
    ['inherited keys', Object.create(started) as unknown],
  ])('fails on a body with %s', async (_label, body) => {
    await signInForTest('approved');
    answer('/v1/sessions', body);
    await expect(startSession(testSession, request)).resolves.toEqual({ kind: 'failed' });
  });

  it.each([
    ['an expired sign-in', new ApiError(401), 'anonymous'],
    ['an account being deleted', new ApiError(403, 'account_deletion_pending'), 'error'],
  ])('hands %s to the sign-in path', async (_label, error, status) => {
    await signInForTest('approved');
    answer('/v1/sessions', error);
    await expect(startSession(testSession, request)).resolves.toEqual({ kind: 'left' });
    expect(testSession.state.status).toBe(status);
  });

  it('hands an access refusal to the access screens', async () => {
    await signInForTest('approved');
    testApi.mockImplementation(async (path) => {
      if (path === '/v1/sessions') throw new ApiError(403, 'access_not_approved');
      if (path === '/v1/access') return { state: 'pending' };
      return respond(path);
    });
    await expect(startSession(testSession, request)).resolves.toEqual({ kind: 'left' });
    expect(testSession.state).toMatchObject({ status: 'authenticated', access: 'pending' });
  });

  it('treats a result that arrives after access ended as handed off', async () => {
    await signInForTest('approved');
    answer('/v1/sessions', new AccessUnavailable());
    await expect(startSession(testSession, request)).resolves.toEqual({ kind: 'left' });
  });
});

describe('sendTurn', () => {
  it('sends the held state and the text with the longer turn timeout', async () => {
    await signInForTest('approved');
    answer('/v1/sessions/turns', turned);
    await expect(sendTurn(testSession, 'signed-state-1', 'How has your week been?')).resolves.toEqual({
      kind: 'reply',
      reply: 'I guess school has been a lot lately.',
      state: 'signed-state-2',
      remainingMs: 512345,
      warning: false,
    });
    expect(TURN_TIMEOUT_MS).toBe(25000);
    expect(callsTo('/v1/sessions/turns')).toEqual([
      [
        '/v1/sessions/turns',
        'POST',
        { state: 'signed-state-1', text: 'How has your week been?' },
        'test-id-token',
        { timeoutMs: 25000 },
      ],
    ]);
  });

  it('reads a conduct warning as a reply the session carries on from (#33)', async () => {
    await signInForTest('approved');
    answer('/v1/sessions/turns', withValue(turned, 'conduct', 'warning'));
    await expect(sendTurn(testSession, 'signed-state-1', 'Hello')).resolves.toEqual({
      kind: 'reply',
      reply: 'I guess school has been a lot lately.',
      state: 'signed-state-2',
      remainingMs: 512345,
      warning: true,
    });
  });

  it('reads a session ended for conduct as its own result, with no reply and no state (#33)', async () => {
    await signInForTest('approved');
    answer('/v1/sessions/turns', { reply: null, state: null, remaining_ms: null, conduct: 'ended' });
    await expect(sendTurn(testSession, 'signed-state-1', 'Hello')).resolves.toEqual({ kind: 'conduct-ended' });
  });

  it('accepts a reply with no time left', async () => {
    await signInForTest('approved');
    answer('/v1/sessions/turns', withValue(turned, 'remaining_ms', 0));
    await expect(sendTurn(testSession, 'signed-state-1', 'Hello')).resolves.toMatchObject({ kind: 'reply', remainingMs: 0 });
  });

  it.each([
    ['the time limit', new ApiError(409, 'session_time_limit'), 'time-up'],
    ['an expired session', new ApiError(409, 'session_expired'), 'lost'],
    ['an invalid state', new ApiError(409, 'state_invalid'), 'lost'],
    ['the turn limit', new ApiError(409, 'turn_limit_reached'), 'turn-limit'],
    ['an unavailable client', new ApiError(503, 'persona_unavailable'), 'lost'],
    ['an unavailable safeguard check', new ApiError(503, 'conduct_unavailable'), 'retryable'],
    ['an invalid turn', new ApiError(400, 'invalid_turn'), 'rejected'],
    ['an invalid request', new ApiError(400, 'invalid_request'), 'rejected'],
    ['a 400 without a code', new ApiError(400), 'rejected'],
    ['a request too large', new ApiError(413), 'rejected'],
    ['a 409 without a known code', new ApiError(409), 'retryable'],
    ['a 503 without a known code', new ApiError(503), 'retryable'],
    ['a server error', new ApiError(500), 'retryable'],
    ['a bad gateway', new ApiError(502), 'retryable'],
    ['a gateway timeout', new ApiError(504), 'retryable'],
    ['too many requests', new ApiError(429), 'retryable'],
    ['a 404', new ApiError(404), 'retryable'],
    ['a 403 without a known code', new ApiError(403), 'retryable'],
    ['a network failure', network, 'retryable'],
    ['a timeout', timedOut, 'retryable'],
  ])('maps %s to %s', async (_label, error, kind) => {
    await signInForTest('approved');
    answer('/v1/sessions/turns', error);
    await expect(sendTurn(testSession, 'signed-state-1', 'Hello')).resolves.toEqual({ kind });
    expect(testSession.state).toMatchObject({ status: 'authenticated', access: 'approved' });
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a list', [turned]],
    ['a missing reply', without(turned, 'reply')],
    ['an empty reply', withValue(turned, 'reply', '')],
    ['a blank reply', withValue(turned, 'reply', '   ')],
    ['a numeric reply', withValue(turned, 'reply', 7)],
    ['a missing state', without(turned, 'state')],
    ['an empty state', withValue(turned, 'state', '')],
    ['a state that is not text', withValue(turned, 'state', { token: 'x' })],
    ['a missing remaining time', without(turned, 'remaining_ms')],
    ['a negative remaining time', withValue(turned, 'remaining_ms', -5)],
    ['a fractional remaining time', withValue(turned, 'remaining_ms', 10.5)],
    ['a NaN remaining time', withValue(turned, 'remaining_ms', Number.NaN)],
    ['a remaining time as text', withValue(turned, 'remaining_ms', '512345')],
    ['an extra key', withValue(turned, 'score', 3)],
    ['inherited keys', Object.create(turned) as unknown],
    ['a missing conduct', without(turned, 'conduct')],
    ['an unknown conduct', withValue(turned, 'conduct', 'terminate')],
    ['a conduct in capitals', withValue(turned, 'conduct', 'WARNING')],
    ['a null conduct', withValue(turned, 'conduct', null)],
    ['a conduct as a flag', withValue(turned, 'conduct', true)],
    ['a warning with no reply', { ...turned, reply: null, conduct: 'warning' }],
    ['an ending that carries a reply', { ...turned, conduct: 'ended' }],
    ['an ending that carries a state', { reply: null, state: 'signed-state-2', remaining_ms: null, conduct: 'ended' }],
    ['an ending that carries the time left', { reply: null, state: null, remaining_ms: 0, conduct: 'ended' }],
    ['an ending missing a field', { reply: null, state: null, conduct: 'ended' }],
  ])('treats a body with %s as worth retrying', async (_label, body) => {
    await signInForTest('approved');
    answer('/v1/sessions/turns', body);
    await expect(sendTurn(testSession, 'signed-state-1', 'Hello')).resolves.toEqual({ kind: 'retryable' });
  });

  it('sends the same turn with the same state again after the safeguard check was unavailable', async () => {
    await signInForTest('approved');
    let calls = 0;
    testApi.mockImplementation(async (called) => {
      if (called !== '/v1/sessions/turns') return respond(called);
      calls += 1;
      if (calls === 1) throw new ApiError(503, 'conduct_unavailable');
      return turned;
    });
    await expect(sendTurn(testSession, 'signed-state-1', 'Hello')).resolves.toEqual({ kind: 'retryable' });
    await expect(sendTurn(testSession, 'signed-state-1', 'Hello')).resolves.toMatchObject({
      kind: 'reply',
      state: 'signed-state-2',
      warning: false,
    });
    const sent = callsTo('/v1/sessions/turns').map((call) => call[2]);
    expect(sent).toEqual([
      { state: 'signed-state-1', text: 'Hello' },
      { state: 'signed-state-1', text: 'Hello' },
    ]);
  });

  it.each([
    ['an expired sign-in', new ApiError(401)],
    ['an account being deleted', new ApiError(403, 'account_deletion_pending')],
    ['a late result after access ended', new AccessUnavailable()],
  ])('hands %s off', async (_label, error) => {
    await signInForTest('approved');
    answer('/v1/sessions/turns', error);
    await expect(sendTurn(testSession, 'signed-state-1', 'Hello')).resolves.toEqual({ kind: 'left' });
  });

  it('hands an access refusal to the access screens', async () => {
    await signInForTest('approved');
    testApi.mockImplementation(async (path) => {
      if (path === '/v1/sessions/turns') throw new ApiError(403, 'access_not_approved');
      if (path === '/v1/access') return { state: 'denied' };
      return respond(path);
    });
    await expect(sendTurn(testSession, 'signed-state-1', 'Hello')).resolves.toEqual({ kind: 'left' });
  });

  it('sends nothing once signed out', async () => {
    await signInForTest('approved');
    await testSession.signOut();
    await expect(sendTurn(testSession, 'signed-state-1', 'Hello')).resolves.toEqual({ kind: 'left' });
    expect(callsTo('/v1/sessions/turns')).toHaveLength(0);
  });
});

describe('endSession', () => {
  it('ends with the held state, waiting longer than the gateway waits for grading (#68)', async () => {
    await signInForTest('approved');
    answer('/v1/sessions/end', ended);
    await expect(endSession(testSession, 'signed-state-2')).resolves.toEqual({
      kind: 'ended',
      endedBy: 'student',
      reason: 'grading_unavailable',
    });
    expect(callsTo('/v1/sessions/end')).toEqual([
      ['/v1/sessions/end', 'POST', { state: 'signed-state-2' }, 'test-id-token', { timeoutMs: END_TIMEOUT_MS }],
    ]);
    // The gateway gives grading 190 seconds.
    expect(END_TIMEOUT_MS).toBe(200_000);
  });

  const report = { contract: 'cst.report', contract_version: '2.0.0', synthetic: false, state: 'pending' };
  const graded = { outcome: 'report', ended_by: 'student', report };

  it.each(['student', 'time_limit'])('hands back the report of an end by %s as it arrived, for the reader to judge (#68)', async (endedBy) => {
    await signInForTest('approved');
    answer('/v1/sessions/end', { ...graded, ended_by: endedBy });
    const result = await endSession(testSession, 'signed-state-2');
    expect(result).toEqual({ kind: 'reported', document: report });
    expect(result.kind === 'reported' && result.document).toBe(report);
  });

  it.each([
    ['nothing a reader would take', null],
    ['a string', 'not a report'],
    ['an unknown contract', { contract: 'other' }],
  ])('leaves a report that is %s to the reader, which refuses it', async (_label, document) => {
    await signInForTest('approved');
    answer('/v1/sessions/end', { ...graded, report: document });
    await expect(endSession(testSession, 'signed-state-2')).resolves.toEqual({ kind: 'reported', document });
  });

  it.each([
    ['a report under an unscored outcome', withValue(graded, 'outcome', 'unscored')],
    ['a report under an unknown outcome', withValue(graded, 'outcome', 'scored')],
    ['a report with an unknown ender', withValue(graded, 'ended_by', 'conduct')],
    ['a report with a missing ender', without(graded, 'ended_by')],
    ['a report with a reason too', withValue(graded, 'reason', 'not_gradable')],
    ['a report with an extra key', withValue(graded, 'score', 4)],
    ['an unscored outcome with a report too', withValue(ended, 'report', report)],
  ])('fails on %s', async (_label, body) => {
    await signInForTest('approved');
    answer('/v1/sessions/end', body);
    await expect(endSession(testSession, 'signed-state-2')).resolves.toEqual({ kind: 'failed' });
  });

  it('sends the end once, and never again on its own after a timeout', async () => {
    await signInForTest('approved');
    answer('/v1/sessions/end', timedOut);
    await expect(endSession(testSession, 'signed-state-2')).resolves.toEqual({ kind: 'failed' });
    expect(callsTo('/v1/sessions/end')).toHaveLength(1);
  });

  it.each([
    ['time_limit', 'empty_session'],
    ['student', 'not_gradable'],
    ['time_limit', 'grading_unavailable'],
    // An earlier end or a conduct ending already closed it: unscored, not lost (#68, R3).
    ['student', 'already_ended'],
    // Grading was tried and no report came back: unscored, not lost (#68, R7).
    ['time_limit', 'grading_failed'],
  ])('reads an end by %s with reason %s', async (endedBy, reason) => {
    await signInForTest('approved');
    answer('/v1/sessions/end', { outcome: 'unscored', reason, ended_by: endedBy });
    await expect(endSession(testSession, 'signed-state-2')).resolves.toEqual({ kind: 'ended', endedBy, reason });
  });

  it('reads a reason this version does not know as unknown, since the session still ended unscored', async () => {
    await signInForTest('approved');
    answer('/v1/sessions/end', withValue(ended, 'reason', 'crashed'));
    await expect(endSession(testSession, 'signed-state-2')).resolves.toEqual({
      kind: 'ended',
      endedBy: 'student',
      reason: 'unknown',
    });
  });

  it.each([
    ['an invalid state', new ApiError(409, 'state_invalid'), 'lost'],
    ['an expired session', new ApiError(409, 'session_expired'), 'lost'],
    ['a 409 without a known code', new ApiError(409), 'failed'],
    ['a rejected request', new ApiError(400, 'invalid_request'), 'failed'],
    ['a server error', new ApiError(500), 'failed'],
    ['an unavailable service', new ApiError(503), 'failed'],
    ['a network failure', network, 'failed'],
    ['a timeout', timedOut, 'failed'],
  ])('maps %s to %s', async (_label, error, kind) => {
    await signInForTest('approved');
    answer('/v1/sessions/end', error);
    await expect(endSession(testSession, 'signed-state-2')).resolves.toEqual({ kind });
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a scored outcome', withValue(ended, 'outcome', 'scored')],
    ['a missing outcome', without(ended, 'outcome')],
    ['a reason that is not text', withValue(ended, 'reason', 7)],
    ['a blank reason', withValue(ended, 'reason', '  ')],
    ['a missing reason', without(ended, 'reason')],
    ['an unknown ender', withValue(ended, 'ended_by', 'conduct')],
    ['an ender in another case', withValue(ended, 'ended_by', 'Student')],
    ['a missing ender', without(ended, 'ended_by')],
    ['an extra key', withValue(ended, 'score', 0)],
    ['inherited keys', Object.create(ended) as unknown],
  ])('fails on a body with %s', async (_label, body) => {
    await signInForTest('approved');
    answer('/v1/sessions/end', body);
    await expect(endSession(testSession, 'signed-state-2')).resolves.toEqual({ kind: 'failed' });
  });

  it.each([
    ['an expired sign-in', new ApiError(401)],
    ['an access refusal', new ApiError(403, 'access_denied')],
    ['a late result after access ended', new AccessUnavailable()],
  ])('hands %s off', async (_label, error) => {
    await signInForTest('approved');
    answer('/v1/sessions/end', error);
    await expect(endSession(testSession, 'signed-state-2')).resolves.toEqual({ kind: 'left' });
  });
});

describe('the session client source', () => {
  const source = readFileSync(resolve(__dirname, '../src/session/sessionApi.ts'), 'utf8').replace(/^\s*\/\/.*$/gm, '');

  it('keeps the transcript unsaved', () => {
    expect(source).toMatch(/SAVE_TRANSCRIPT\s*=\s*false/);
    expect(source).not.toMatch(/save_transcript:\s*true/);
  });

  it('never logs, stores or tracks session content', () => {
    expect(source).not.toMatch(/console\.|localStorage|sessionStorage|indexedDB|AsyncStorage|SecureStore|tokenStore|analytics|Linking|router/i);
  });

  it('never imports an audio module (R9)', () => {
    expect(source).not.toMatch(/expo-av|expo-audio|Audio|microphone|getUserMedia/i);
  });
});
