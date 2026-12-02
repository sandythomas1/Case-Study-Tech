import { median, summarize } from './percentiles';
import { CLIP_BYTES_PER_SECOND } from './pcm';
import {
  BENCH_CLIP_COUNT,
  BENCH_SCENARIOS,
  type BenchApi,
  type BenchClient,
  type BenchProvider,
  type PcmPlayer,
  type Playback,
  type StageTimings,
} from './types';
import { corpusWer, wordErrors, type WordErrors } from './wer';

// The speech bake-off measurement protocol (#20, plan: Measurement protocol). The runner drives the
// bench API and the player; it holds transcripts, replies and audio only for the turn in flight and
// returns numbers and codes only (T6, L3). Nothing is logged or stored.

export const PROTOCOL = Object.freeze({
  minTimedTurns: 30,
  // Pause after each reply has played, so turns don't queue up behind one another.
  gapMs: 2000,
  // How long past a reply's length to wait for the player to report its end.
  playbackGraceMs: 3000,
  // A session with less time than this left is replaced before the next turn.
  minRemainingMs: 60_000,
  // Failed calls (setup and timed) after which a provider's run is given up.
  maxFailures: 10,
});

// Codes after which the held session can't take another turn. The bench starts a new one and tries
// the same clip again; the provider isn't at fault, so it isn't a timed failure.
const SESSION_OVER = new Set(['session_time_limit', 'turn_limit_reached', 'state_invalid', 'session_expired']);

const MS_PER_SECOND = 1000;

// Which provider goes first alternates by client, so neither always runs on a cold network path.
export function providerOrder(client: BenchClient): readonly BenchProvider[] {
  return client === 'device' ? ['google', 'deepgram'] : ['deepgram', 'google'];
}

export type Phase = 'warm-up' | 'timed' | 'done';
export type Progress = Readonly<{ provider: BenchProvider; phase: Phase; timed: number; target: number; failures: number }>;

export type RunOptions = Readonly<{
  client: BenchClient;
  api: BenchApi;
  player: PcmPlayer;
  // The clock the player's `startedAtMs` is read on, in milliseconds.
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  timedTurns?: number;
  maxFailures?: number;
  isCancelled?: () => boolean;
  onProgress?: (progress: Progress) => void;
}>;

// `stopped`: at least one provider was given up after too many failures.
// `left`: the sign-in or access screens took over.
export type Outcome = 'complete' | 'stopped' | 'left' | 'cancelled';

type Sample = Readonly<{
  latencyMs: number;
  responseMs: number;
  outputLatencyMs: number | null;
  timings: StageTimings;
  errors: WordErrors;
  audioMs: number;
  chars: number;
}>;

type Spread = Readonly<{ p50: number | null; p95: number | null }>;

export type ProviderReport = Readonly<{
  provider: BenchProvider;
  complete: boolean;
  n: number;
  // Request start to playback start, plus the platform's output latency.
  latency: Readonly<{ n: number; p50: number | null; p95: number | null }>;
  latenciesMs: readonly number[];
  // Request start to the parsed response.
  responseMs: Spread;
  // The response time less the server's own total: network, gateway and client parsing.
  networkMs: Spread;
  outputLatencyP50Ms: number | null;
  stageP50Ms: Readonly<{ stt: number | null; persona: number | null; ttsFirstChunk: number | null; tts: number | null; total: number | null }>;
  wer: number | null;
  // Timed turns that failed, by code.
  failures: Readonly<Record<string, number>>;
  failureCount: number;
  // Warm-up, start, clip and session-over failures, by code. Not part of the timed numbers.
  setupFailures: Readonly<Record<string, number>>;
  sessions: number;
  audioSecondsIn: number;
  charsOut: number;
}>;

export type BenchReport = Readonly<{
  client: BenchClient;
  order: readonly BenchProvider[];
  outcome: Outcome;
  target: number;
  providers: readonly ProviderReport[];
}>;

const round = (value: number, places = 0) => {
  const scale = 10 ** places;
  return Math.round(value * scale) / scale;
};
const roundOrNull = (value: number | undefined, places = 0) => (value === undefined ? null : round(value, places));
const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const spread = (values: readonly number[]): Spread => {
  const { p50, p95 } = summarize(values);
  return { p50: p50 === null ? null : round(p50), p95: p95 === null ? null : round(p95) };
};

class Tally {
  private readonly counts = new Map<string, number>();
  add(code: string) {
    this.counts.set(code, (this.counts.get(code) ?? 0) + 1);
  }
  get total() {
    return sum([...this.counts.values()]);
  }
  toRecord(): Record<string, number> {
    return Object.fromEntries(this.counts);
  }
}

type Block = {
  provider: BenchProvider;
  samples: Sample[];
  failures: Tally;
  setupFailures: Tally;
  sessions: number;
};

type BlockEnd = Exclude<Outcome, 'stopped'> | 'gave-up';

function checkOptions(timedTurns: number, maxFailures: number) {
  if (!Number.isSafeInteger(timedTurns) || timedTurns < PROTOCOL.minTimedTurns) {
    throw new RangeError(`The protocol needs at least ${PROTOCOL.minTimedTurns} timed turns per provider.`);
  }
  if (!Number.isSafeInteger(maxFailures) || maxFailures < 1) throw new RangeError('The failure limit must be a positive whole number.');
}

// Waits for the reply to finish playing, or for its length plus a grace period if the player never
// says it ended.
async function playedOut(playback: Playback, sleep: RunOptions['sleep']) {
  await Promise.race([playback.ended.catch(() => undefined), sleep(playback.durationMs + PROTOCOL.playbackGraceMs)]);
}

async function runBlock(provider: BenchProvider, options: RunOptions, target: number, maxFailures: number): Promise<[Block, BlockEnd]> {
  const { api, player, now, sleep } = options;
  const block: Block = { provider, samples: [], failures: new Tally(), setupFailures: new Tally(), sessions: 0 };
  const failureTotal = () => block.failures.total + block.setupFailures.total;
  const progress = (phase: Phase) =>
    options.onProgress?.({ provider, phase, timed: block.samples.length, target, failures: failureTotal() });

  let state: string | undefined;
  let remainingMs = 0;
  let starts = 0;
  // The clip cursor moves only on a completed turn, so both providers are timed on the same clips.
  let cursor = 0;
  let warmedUp = false;

  progress('warm-up');
  while (block.samples.length < target) {
    if (options.isCancelled?.()) return [block, 'cancelled'];
    if (failureTotal() >= maxFailures) return [block, 'gave-up'];

    if (state === undefined || remainingMs < PROTOCOL.minRemainingMs) {
      const started = await api.start(BENCH_SCENARIOS[starts % BENCH_SCENARIOS.length]);
      starts += 1;
      if (started.kind === 'left') return [block, 'left'];
      if (started.kind === 'failed') {
        block.setupFailures.add(started.code);
        continue;
      }
      ({ state, remainingMs } = started);
      block.sessions += 1;
      continue;
    }

    const index = cursor % BENCH_CLIP_COUNT;
    const clip = await api.clip(state, index);
    if (clip.kind === 'left') return [block, 'left'];
    if (clip.kind === 'failed') {
      block.setupFailures.add(clip.code);
      if (SESSION_OVER.has(clip.code)) state = undefined;
      continue;
    }

    const timed = warmedUp;
    const fail = (code: string) => (timed ? block.failures : block.setupFailures).add(code);
    await api.warm();
    const t0 = now();
    const result = await api.turn({ state, provider, audio: clip.audio });
    const tResponse = now();
    if (result.kind === 'left') return [block, 'left'];
    if (result.kind === 'failed') {
      if (SESSION_OVER.has(result.code)) {
        block.setupFailures.add(result.code);
        state = undefined;
        continue;
      }
      fail(result.code);
      await sleep(PROTOCOL.gapMs);
      continue;
    }
    ({ state, remainingMs } = result);

    let playback: Playback;
    try {
      playback = await player.play(result.audio);
    } catch {
      fail('playback_failed');
      await sleep(PROTOCOL.gapMs);
      continue;
    }
    const t1 = playback.startedAtMs + (playback.outputLatencyMs ?? 0);
    await playedOut(playback, sleep);
    cursor += 1;

    if (timed) {
      block.samples.push({
        latencyMs: t1 - t0,
        responseMs: tResponse - t0,
        outputLatencyMs: playback.outputLatencyMs,
        timings: result.timings,
        errors: wordErrors(clip.text, result.transcript),
        audioMs: (clip.bytes / CLIP_BYTES_PER_SECOND) * MS_PER_SECOND,
        chars: [...result.reply].length,
      });
    }
    warmedUp = true;
    progress('timed');
    await sleep(PROTOCOL.gapMs);
  }
  progress('done');
  return [block, 'complete'];
}

function stageP50(samples: readonly Sample[], stage: keyof StageTimings) {
  return roundOrNull(median(samples.map((sample) => sample.timings[stage])));
}

export function providerReport(block: Block, target: number): ProviderReport {
  const { samples } = block;
  const latencies = samples.map((sample) => round(sample.latencyMs));
  const responses = samples.map((sample) => sample.responseMs);
  const outputLatencies = samples.flatMap((sample) => (sample.outputLatencyMs === null ? [] : [sample.outputLatencyMs]));
  return {
    provider: block.provider,
    complete: samples.length >= target,
    n: samples.length,
    latency: summarize(latencies),
    latenciesMs: latencies,
    responseMs: spread(responses),
    networkMs: spread(samples.map((sample) => sample.responseMs - sample.timings.totalMs)),
    outputLatencyP50Ms: roundOrNull(median(outputLatencies), 1),
    stageP50Ms: {
      stt: stageP50(samples, 'sttMs'),
      persona: stageP50(samples, 'personaMs'),
      ttsFirstChunk: stageP50(samples, 'ttsFirstChunkMs'),
      tts: stageP50(samples, 'ttsMs'),
      total: stageP50(samples, 'totalMs'),
    },
    wer: roundOrNull(corpusWer(samples.map((sample) => sample.errors)), 4),
    failures: block.failures.toRecord(),
    failureCount: block.failures.total,
    setupFailures: block.setupFailures.toRecord(),
    sessions: block.sessions,
    audioSecondsIn: round(sum(samples.map((sample) => sample.audioMs)) / MS_PER_SECOND, 1),
    charsOut: sum(samples.map((sample) => sample.chars)),
  };
}

// Runs the whole protocol: per provider, in the client's order, one untimed warm-up turn and then
// `timedTurns` timed turns. A provider given up after too many failures doesn't stop the next one;
// leaving the signed-in app or cancelling stops the run, keeping what was measured.
export async function runBench(options: RunOptions): Promise<BenchReport> {
  const target = options.timedTurns ?? PROTOCOL.minTimedTurns;
  const maxFailures = options.maxFailures ?? PROTOCOL.maxFailures;
  checkOptions(target, maxFailures);

  const order = providerOrder(options.client);
  const providers: ProviderReport[] = [];
  let outcome: Outcome = 'complete';
  for (const provider of order) {
    const [block, end] = await runBlock(provider, options, target, maxFailures);
    providers.push(providerReport(block, target));
    if (end === 'left' || end === 'cancelled') {
      outcome = end;
      break;
    }
    if (end === 'gave-up') outcome = 'stopped';
  }
  return { client: options.client, order, outcome, target, providers };
}
