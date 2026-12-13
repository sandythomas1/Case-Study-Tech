import { ApiError } from '../src/auth/transport';
import { VOICE_TURN_TIMEOUT_MS, sendVoiceTurn } from '../src/voice/voiceTurnApi';
import { callsTo, resetSession, respond, signInForTest, testApi, testSession } from './support/auth';

// The client for a live voice turn (#219): what it sends, how it reads the answer, and how each
// failure maps to what the voice screen does next.

beforeEach(resetSession);

const PATH = '/v1/sessions/voice-turns';
const REPLY_AUDIO = 'AAABAAIA'; // 6 bytes: three 16-bit samples
const turned = {
  heard: 'Synthetic words the student said.',
  reply: 'I guess school has been a lot lately.',
  state: 'signed-state-2',
  remaining_ms: 512345,
  conduct: 'none',
  audio: REPLY_AUDIO,
};

function answer(body: unknown) {
  testApi.mockImplementation(async (called) => {
    if (called !== PATH) return respond(called);
    if (body instanceof Error) throw body;
    return body;
  });
}

describe('sendVoiceTurn', () => {
  it('sends the state and audio, with the longer voice timeout, and reads the reply and its speech', async () => {
    await signInForTest('approved');
    answer(turned);

    const result = await sendVoiceTurn(testSession, 'signed-state-1', 'AAAA');

    expect(result).toEqual({
      kind: 'reply',
      heard: turned.heard,
      reply: turned.reply,
      state: 'signed-state-2',
      remainingMs: 512345,
      warning: false,
      audio: new Uint8Array([0, 0, 1, 0, 2, 0]),
    });
    const [call] = callsTo(PATH);
    expect(call?.[2]).toEqual({ state: 'signed-state-1', audio: 'AAAA' });
    expect(VOICE_TURN_TIMEOUT_MS).toBe(28_000);
  });

  it('reads a warning, and a reply that could not be spoken as text only', async () => {
    await signInForTest('approved');
    answer({ ...turned, conduct: 'warning', audio: null });

    await expect(sendVoiceTurn(testSession, 's', 'AAAA')).resolves.toMatchObject({ kind: 'reply', warning: true, audio: undefined });
  });

  it('reads a conduct end, which carries nothing to continue with', async () => {
    await signInForTest('approved');
    answer({ heard: turned.heard, reply: null, state: null, remaining_ms: null, conduct: 'ended', audio: null });

    await expect(sendVoiceTurn(testSession, 's', 'AAAA')).resolves.toEqual({ kind: 'conduct-ended' });
  });

  it.each([
    ['a missing field', { ...turned, audio: undefined }],
    ['an extra field', { ...turned, extra: 1 }],
    ['an unknown conduct', { ...turned, conduct: 'maybe' }],
    ['audio that is not base64', { ...turned, audio: 'not base64!' }],
    ['audio that is not whole samples', { ...turned, audio: 'AA==' }],
    ['a conduct end that still carries a state', { ...turned, conduct: 'ended', reply: null, remaining_ms: null, audio: null }],
  ])('treats %s as malformed and retryable', async (_label, body) => {
    await signInForTest('approved');
    answer(body);

    await expect(sendVoiceTurn(testSession, 's', 'AAAA')).resolves.toEqual({ kind: 'retryable' });
  });

  it.each([
    ['nothing heard', new ApiError(422, 'nothing_heard'), 'retryable'],
    ['speech unavailable', new ApiError(503, 'speech_unavailable'), 'retryable'],
    ['speech timed out (a 504, body unread)', new ApiError(504), 'retryable'],
    ['the safeguard check unavailable', new ApiError(503, 'conduct_unavailable'), 'retryable'],
    ['audio the server refused', new ApiError(422, 'invalid_audio'), 'rejected'],
    ['a crisis scenario', new ApiError(422, 'scenario_unavailable'), 'rejected'],
    ['the persona failing', new ApiError(503, 'persona_unavailable'), 'lost'],
    ['an unusable state', new ApiError(409, 'state_invalid'), 'lost'],
    ['the time limit', new ApiError(409, 'session_time_limit'), 'time-up'],
    ['the turn limit', new ApiError(409, 'turn_limit_reached'), 'turn-limit'],
    ['a network failure', new TypeError('Network request failed'), 'retryable'],
  ])('maps %s to %s', async (_label, error, kind) => {
    await signInForTest('approved');
    answer(error);

    await expect(sendVoiceTurn(testSession, 's', 'AAAA')).resolves.toEqual({ kind });
  });

  it('sends nothing unless access is approved', async () => {
    await signInForTest('pending');

    await expect(sendVoiceTurn(testSession, 's', 'AAAA')).resolves.toEqual({ kind: 'left' });
    expect(callsTo(PATH)).toHaveLength(0);
  });
});
