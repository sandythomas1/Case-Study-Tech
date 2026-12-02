import { ApiError } from '../auth/errors';
import type { ProtectedSession } from '../auth/handedOff';
import type { Session } from '../auth/session';
import { call, startSession, TURN_TIMEOUT_MS } from '../session/sessionApi';
import { base64ByteLength, decodeBase64, isBase64 } from './pcm';
import type { BenchApi, BenchProvider, BenchScenario, Clip, Failed, Reply, Started, StageTimings } from './types';

// The bench's client for the dev-only speech routes (#20, D-3). Every call goes through the
// signed-in session's protected request to the gateway the app already uses (T1): no vendor host,
// SDK or key is ever involved here. Nothing is logged or stored.

const CLIPS_PATH = '/v1/sessions/speech-bench/clips';
const TURNS_PATH = '/v1/sessions/speech-bench/turns';

export type BenchSession = ProtectedSession & Pick<Session, 'accessToken'>;

type Fields = Record<string, unknown>;

function exactly(body: unknown, keys: readonly string[]): Fields | undefined {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return undefined;
  const own = Object.keys(body);
  if (own.length !== keys.length || !keys.every((key) => own.includes(key))) return undefined;
  return body as Fields;
}

const isMilliseconds = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

const isText = (value: unknown): value is string => typeof value === 'string' && value.trim() !== '';

// Base64 audio holding whole 16-bit samples.
const isPcmBase64 = (value: unknown): value is string =>
  typeof value === 'string' && isBase64(value) && base64ByteLength(value) % 2 === 0;

const malformed: Failed = { kind: 'failed', code: 'malformed_response' };

// A fixed code for a failed call. Only the status and the transport's allowlisted code are read,
// never an error's message, so nothing from a response or the network stack reaches the results.
export function failureCode(error: unknown): string {
  if (error instanceof ApiError) return error.code ?? `http_${error.status}`;
  if (error instanceof Error && error.name === 'TimeoutError') return 'client_timeout';
  if (error instanceof Error && error.name === 'AbortError') return 'client_aborted';
  if (error instanceof TypeError) return 'network_error';
  return 'client_error';
}

const failed = (error: unknown): Failed => ({ kind: 'failed', code: failureCode(error) });

function parseClip(body: unknown): Clip | undefined {
  const fields = exactly(body, ['audio', 'text']);
  if (!fields || !isPcmBase64(fields.audio) || !isText(fields.text)) return undefined;
  const { audio, text } = fields;
  return { kind: 'clip', audio, bytes: base64ByteLength(audio), text };
}

const timingKeys = ['stt_ms', 'persona_ms', 'tts_first_chunk_ms', 'tts_ms', 'total_ms'] as const;

function parseTimings(body: unknown): StageTimings | undefined {
  const fields = exactly(body, timingKeys);
  if (!fields || !timingKeys.every((key) => isMilliseconds(fields[key]))) return undefined;
  const value = (key: (typeof timingKeys)[number]) => fields[key] as number;
  return {
    sttMs: value('stt_ms'),
    personaMs: value('persona_ms'),
    ttsFirstChunkMs: value('tts_first_chunk_ms'),
    ttsMs: value('tts_ms'),
    totalMs: value('total_ms'),
  };
}

function parseReply(body: unknown): Reply | undefined {
  const fields = exactly(body, ['transcript', 'reply', 'state', 'remaining_ms', 'audio', 'timings']);
  if (!fields) return undefined;
  const { transcript, reply, state, remaining_ms: remainingMs, audio } = fields;
  const timings = parseTimings(fields.timings);
  // An empty transcript is a real result: the provider heard nothing, and WER counts every word missed.
  if (typeof transcript !== 'string' || !isText(reply) || !isText(state)) return undefined;
  if (!isMilliseconds(remainingMs) || !Number.isSafeInteger(remainingMs) || !isPcmBase64(audio) || !timings) return undefined;
  return { kind: 'reply', transcript, reply, state, remainingMs, audio: decodeBase64(audio), timings };
}

const startCodes = { unavailable: 'scenario_unavailable', 'opt-in': 'opt_in_required', failed: 'start_failed' } as const;

export function createBenchApi(session: BenchSession): BenchApi {
  return {
    async start(scenario: BenchScenario): Promise<Started | Failed | { kind: 'left' }> {
      // The existing start route, text modality, no opt-in and saving off (#32's request as is).
      const result = await startSession(session, { scenarioId: scenario, optedIn: false });
      if (result.kind === 'started') return { kind: 'started', state: result.state, remainingMs: result.remainingMs };
      if (result.kind === 'left') return result;
      return { kind: 'failed', code: startCodes[result.kind] };
    },
    clip(state: string, index: number) {
      return call<Clip | Failed>(session, { path: CLIPS_PATH, body: { state, index } }, parseClip, failed, malformed);
    },
    async warm() {
      try {
        await session.accessToken();
      } catch {
        // A signed-out session is reported by the next call, as `left`.
      }
    },
    turn(request: Readonly<{ state: string; provider: BenchProvider; audio: string }>) {
      const body = { state: request.state, provider: request.provider, audio: request.audio };
      return call<Reply | Failed>(session, { path: TURNS_PATH, body, timeoutMs: TURN_TIMEOUT_MS }, parseReply, failed, malformed);
    },
  };
}
