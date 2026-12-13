import type { ProtectedSession } from '../auth/handedOff';
import { call, exactly, failedWith, isMilliseconds, isText, oneOf, turnFailure, type TurnResult } from '../session/sessionApi';

// The client for a live voice turn on the session service (Issue 219). Kept apart from the text
// client, which never handles audio (R9). The signed state goes back and forth exactly as in text;
// audio and words are held in memory for this turn only and never logged or stored.

// A spoken turn waits on transcription, the persona and synthesis. The server gives up at 26 s and the
// gateway at 30 s, so the app waits 28 s and hears the server's own answer first (Issue 219).
export const VOICE_TURN_TIMEOUT_MS = 28_000;

// A spoken turn's outcome. `audio` is the reply's speech, 24 kHz s16le mono PCM held in memory only,
// or undefined when the reply couldn't be spoken: the screen shows it as text instead (#43 R5).
export type VoiceTurnSent =
  | Exclude<TurnResult, { kind: 'reply' }>
  | {
      kind: 'reply';
      heard: string;
      reply: string;
      state: string;
      remainingMs: number;
      warning: boolean;
      audio: Uint8Array | undefined;
    };

// Standard padded base64 with at least one byte.
const base64Audio = /^(?=.)(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function decodeAudio(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function parseVoiceTurn(body: unknown): VoiceTurnSent | undefined {
  const fields = exactly(body, ['heard', 'reply', 'state', 'remaining_ms', 'conduct', 'audio']);
  if (!fields || typeof fields.heard !== 'string') return undefined;
  const { heard, reply, state, remaining_ms: remaining, audio } = fields;
  const conduct = oneOf(['none', 'warning', 'ended'] as const, fields.conduct);
  if (conduct === 'ended')
    return reply === null && state === null && remaining === null && audio === null ? { kind: 'conduct-ended' } : undefined;
  if (!conduct || !isText(heard) || !isText(reply) || !isText(state) || !isMilliseconds(remaining)) return undefined;
  if (audio !== null && (typeof audio !== 'string' || !base64Audio.test(audio))) return undefined;
  const speech = audio === null ? undefined : decodeAudio(audio);
  if (speech !== undefined && speech.length % 2 !== 0) return undefined;
  return { kind: 'reply', heard, reply, state, remainingMs: remaining, warning: conduct === 'warning', audio: speech };
}

function voiceTurnFailure(error: unknown): VoiceTurnSent {
  // Silence or noise reached no one, so the same state takes the next try.
  if (failedWith(error, 422, 'nothing_heard')) return { kind: 'retryable' };
  // Speech or the safeguard check was briefly unavailable; nothing changed on the server.
  if (failedWith(error, 503, 'speech_unavailable')) return { kind: 'retryable' };
  if (failedWith(error, 422)) return { kind: 'rejected' };
  return turnFailure(error);
}

// Sends what the student said, as base64 16 kHz s16le mono PCM, with the held `state`.
export function sendVoiceTurn(session: ProtectedSession, state: string, audio: string): Promise<VoiceTurnSent> {
  return call(
    session,
    { path: '/v1/sessions/voice-turns', body: { state, audio }, timeoutMs: VOICE_TURN_TIMEOUT_MS },
    parseVoiceTurn,
    voiceTurnFailure,
    { kind: 'retryable' },
  );
}
