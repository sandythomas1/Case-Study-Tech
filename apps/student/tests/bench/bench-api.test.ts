import { ApiError } from '../../src/auth/transport';
import { createBenchApi } from '../../src/bench/benchApi';
import { TURN_TIMEOUT_MS } from '../../src/session/sessionApi';
import { callsTo, resetSession, respond, signInForTest, testApi, testSession } from '../support/auth';

const clipAudio = Buffer.from(new Uint8Array(64)).toString('base64');
const replyPcm = new Uint8Array([1, 0, 2, 0]);
const replyAudio = Buffer.from(replyPcm).toString('base64');
const timings = { stt_ms: 310, persona_ms: 900, tts_first_chunk_ms: 120, tts_ms: 400, total_ms: 1650 };
const turnBody = {
  transcript: 'what brings you here',
  reply: 'I guess my mom made me come.',
  state: 'signed-next',
  remaining_ms: 500_000,
  audio: replyAudio,
  timings,
};
const started = { session_id: 's-1', state: 'signed-0', time_limit_ms: 600_000, remaining_ms: 600_000 };

function answer(bench: Record<string, () => unknown>) {
  testApi.mockImplementation(async (path) => (path in bench ? bench[path]() : respond(path)));
}

const api = () => createBenchApi(testSession);

beforeEach(async () => {
  await resetSession();
  await signInForTest('approved');
});

describe('bench session start', () => {
  it('starts a text session with no opt-in and no saving, through the existing start route', async () => {
    answer({ '/v1/sessions': () => started });
    await expect(api().start('routine_intake')).resolves.toEqual({ kind: 'started', state: 'signed-0', remainingMs: 600_000 });
    const [, method, body] = callsTo('/v1/sessions')[0];
    expect(method).toBe('POST');
    expect(body).toEqual({ scenario_id: 'routine_intake', crisis_opt_in: false, save_transcript: false, modality: 'text' });
  });

  it.each([
    [new ApiError(404, 'scenario_unavailable'), 'scenario_unavailable'],
    [new ApiError(403, 'opt_in_required'), 'opt_in_required'],
    [new ApiError(500), 'start_failed'],
  ])('names a refused start by code', async (error, code) => {
    answer({ '/v1/sessions': () => { throw error; } });
    await expect(api().start('resistant_client')).resolves.toEqual({ kind: 'failed', code });
  });
});

describe('bench clips', () => {
  it('asks for the clip by index with the held state, and keeps its base64 as sent', async () => {
    answer({ '/v1/sessions/speech-bench/clips': () => ({ audio: clipAudio, text: 'What brings you here?' }) });
    await expect(api().clip('signed-0', 7)).resolves.toEqual({ kind: 'clip', audio: clipAudio, bytes: 64, text: 'What brings you here?' });
    const [, method, body] = callsTo('/v1/sessions/speech-bench/clips')[0];
    expect(method).toBe('POST');
    expect(body).toEqual({ state: 'signed-0', index: 7 });
  });

  it.each([
    ['extra fields', { audio: clipAudio, text: 'Hello.', words: 1 }],
    ['no audio', { text: 'Hello.' }],
    ['audio that is not base64', { audio: 'not base64!', text: 'Hello.' }],
    ['a partial sample', { audio: Buffer.from([1, 2, 3]).toString('base64'), text: 'Hello.' }],
    ['no reference text', { audio: clipAudio }],
    ['reference text that is not a string', { audio: clipAudio, text: 3 }],
    ['empty reference text', { audio: clipAudio, text: ' ' }],
  ])('refuses a clip answer with %s', async (_, body) => {
    answer({ '/v1/sessions/speech-bench/clips': () => body });
    await expect(api().clip('signed-0', 0)).resolves.toEqual({ kind: 'failed', code: 'malformed_response' });
  });
});

describe('bench turns', () => {
  it('posts the state, provider and clip with the turn timeout, and decodes the reply speech', async () => {
    answer({ '/v1/sessions/speech-bench/turns': () => turnBody });
    const result = await api().turn({ state: 'signed-0', provider: 'deepgram', audio: clipAudio });
    expect(result).toEqual({
      kind: 'reply',
      transcript: turnBody.transcript,
      reply: turnBody.reply,
      state: 'signed-next',
      remainingMs: 500_000,
      audio: replyPcm,
      timings: { sttMs: 310, personaMs: 900, ttsFirstChunkMs: 120, ttsMs: 400, totalMs: 1650 },
    });
    const [, method, body, , options] = callsTo('/v1/sessions/speech-bench/turns')[0];
    expect(method).toBe('POST');
    expect(body).toEqual({ state: 'signed-0', provider: 'deepgram', audio: clipAudio });
    expect(options).toEqual({ timeoutMs: TURN_TIMEOUT_MS });
  });

  it('accepts an empty transcript, which counts as every word missed', async () => {
    answer({ '/v1/sessions/speech-bench/turns': () => ({ ...turnBody, transcript: '' }) });
    await expect(api().turn({ state: 's', provider: 'google', audio: clipAudio })).resolves.toMatchObject({ kind: 'reply', transcript: '' });
  });

  it.each([
    ['a missing field', Object.fromEntries(Object.entries(turnBody).filter(([key]) => key !== 'timings'))],
    ['an extra field', { ...turnBody, debug: 'x' }],
    ['an empty reply', { ...turnBody, reply: ' ' }],
    ['no state', { ...turnBody, state: '' }],
    ['a negative time left', { ...turnBody, remaining_ms: -1 }],
    ['reply audio that is not base64', { ...turnBody, audio: '%%%%' }],
    ['a partial reply sample', { ...turnBody, audio: Buffer.from([1, 2, 3]).toString('base64') }],
    ['an extra timing', { ...turnBody, timings: { ...timings, queue_ms: 1 } }],
    ['a missing timing', { ...turnBody, timings: { ...timings, tts_ms: undefined } }],
    ['a negative timing', { ...turnBody, timings: { ...timings, stt_ms: -3 } }],
    ['a timing that is not a number', { ...turnBody, timings: { ...timings, stt_ms: '3' } }],
  ])('refuses a turn answer with %s', async (_, body) => {
    answer({ '/v1/sessions/speech-bench/turns': () => body });
    await expect(api().turn({ state: 's', provider: 'google', audio: clipAudio })).resolves.toEqual({
      kind: 'failed',
      code: 'malformed_response',
    });
  });

  it.each([
    [new ApiError(409, 'session_time_limit'), 'session_time_limit'],
    [new ApiError(409, 'turn_limit_reached'), 'turn_limit_reached'],
    [new ApiError(503, 'persona_unavailable'), 'persona_unavailable'],
    [new ApiError(422), 'http_422'],
    [new ApiError(503), 'http_503'],
    [new ApiError(504), 'http_504'],
    [Object.assign(new Error('The operation timed out.'), { name: 'TimeoutError' }), 'client_timeout'],
    [new TypeError('Network request failed'), 'network_error'],
    [new Error('private detail'), 'client_error'],
  ])('names a failed turn only by code', async (error, code) => {
    answer({ '/v1/sessions/speech-bench/turns': () => { throw error; } });
    const result = await api().turn({ state: 's', provider: 'google', audio: clipAudio });
    expect(result).toEqual({ kind: 'failed', code });
    expect(JSON.stringify(result)).not.toMatch(/private|timed out|Network request/);
  });

  it('stops when the sign-in ends', async () => {
    answer({ '/v1/sessions/speech-bench/turns': () => { throw new ApiError(401); } });
    await expect(api().turn({ state: 's', provider: 'google', audio: clipAudio })).resolves.toEqual({ kind: 'left' });
  });

  it('stops when access is no longer approved', async () => {
    answer({ '/v1/sessions/speech-bench/turns': () => { throw new ApiError(403, 'access_not_approved'); } });
    await expect(api().turn({ state: 's', provider: 'google', audio: clipAudio })).resolves.toEqual({ kind: 'left' });
  });
});

describe('token warm-up', () => {
  it('reads the sign-in token outside the timed call', async () => {
    const spy = jest.spyOn(testSession, 'accessToken');
    await api().warm();
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('never throws, so a signed-out warm-up leaves the next call to report it', async () => {
    await testSession.signOut();
    await expect(api().warm()).resolves.toBeUndefined();
  });
});

describe('gateway only (T1)', () => {
  it('calls only relative gateway paths through the protected session', async () => {
    answer({
      '/v1/sessions': () => started,
      '/v1/sessions/speech-bench/clips': () => ({ audio: clipAudio, text: 'Hello.' }),
      '/v1/sessions/speech-bench/turns': () => turnBody,
    });
    const bench = api();
    await bench.start('routine_intake');
    await bench.clip('signed-0', 0);
    await bench.turn({ state: 'signed-0', provider: 'google', audio: clipAudio });
    const benchPaths = testApi.mock.calls.map(([path]) => path).filter((path) => path.startsWith('/v1/sessions'));
    expect(benchPaths).toEqual(['/v1/sessions', '/v1/sessions/speech-bench/clips', '/v1/sessions/speech-bench/turns']);
    for (const [path] of testApi.mock.calls) expect(path).toMatch(/^\/v1\//);
  });
});
