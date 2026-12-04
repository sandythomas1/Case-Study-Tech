// Shared shapes for the speech bake-off harness (#20). Every result type holds numbers and codes only:
// transcripts, replies and audio never leave the turn that received them (T6, L3).

export const BENCH_PROVIDERS = ['google', 'deepgram'] as const;
export type BenchProvider = (typeof BENCH_PROVIDERS)[number];

// Non-crisis scenarios only (T13). The server also refuses a crisis_risk state on the bench routes.
export const BENCH_SCENARIOS = ['routine_intake', 'resistant_client'] as const;
export type BenchScenario = (typeof BENCH_SCENARIOS)[number];

export type BenchClient = 'device' | 'web';

// The server's committed synthetic clips, indexed 0–31. The server holds their reference lines and
// sends each with its clip.
export const BENCH_CLIP_COUNT = 32;

// The server's stage timings for one turn, in milliseconds (plan: Streaming estimate).
export type StageTimings = Readonly<{
  sttMs: number;
  personaMs: number;
  ttsFirstChunkMs: number;
  ttsMs: number;
  totalMs: number;
}>;

// A failed call, named by a fixed code: the server's error code, `http_<status>` when the transport
// passes no code on, or a client code such as `client_timeout`. Never a message or a body.
export type Failed = { kind: 'failed'; code: string };
// The sign-in or access screens took over, so the run stops.
export type Left = { kind: 'left' };

export type Started = { kind: 'started'; state: string; remainingMs: number };
// `audio` is the clip as the server sent it (base64), passed back unchanged on the timed turn.
// `text` is the clip's reference line, which WER is scored against. Held for the turn only.
export type Clip = { kind: 'clip'; audio: string; bytes: number; text: string };
export type Reply = {
  kind: 'reply';
  transcript: string;
  reply: string;
  state: string;
  remainingMs: number;
  // The reply speech: 24 kHz, 16-bit little-endian, mono PCM, held in memory only.
  audio: Uint8Array;
  timings: StageTimings;
};

export interface BenchApi {
  // Untimed: starts a text session for a non-crisis scenario, through the existing start route.
  start(scenario: BenchScenario): Promise<Started | Failed | Left>;
  // Untimed: the committed synthetic clip at `index` (0–31).
  clip(state: string, index: number): Promise<Clip | Failed | Left>;
  // Untimed: makes sure the sign-in token is fresh, so the timed call never waits on a refresh.
  warm(): Promise<void>;
  // Timed: one voice turn with the clip, through the gateway.
  turn(request: Readonly<{ state: string; provider: BenchProvider; audio: string }>): Promise<Reply | Failed | Left>;
}

export type Playback = Readonly<{
  // The harness clock reading at the moment the source was started.
  startedAtMs: number;
  // The audio output latency the platform reports, or null where it reports none.
  outputLatencyMs: number | null;
  durationMs: number;
  ended: Promise<void>;
}>;

export interface PcmPlayer {
  // Must run inside the user's press on the web, where audio may only start after a gesture.
  resume(): Promise<void>;
  // Plays 24 kHz s16le mono PCM from memory.
  play(pcm: Uint8Array): Promise<Playback>;
  close(): Promise<void>;
}
