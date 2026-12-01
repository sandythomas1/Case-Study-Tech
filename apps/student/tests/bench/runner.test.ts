import { PROTOCOL, providerOrder, runBench, type BenchReport, type RunOptions } from '../../src/bench/runner';
import { BENCH_CLIP_COUNT } from '../../src/bench/types';
import type { BenchApi, BenchProvider, BenchScenario, Failed, Left, PcmPlayer, Reply } from '../../src/bench/types';

// Content the fakes hand the runner. None of it may appear in a report.
const PRIVATE_REPLY = 'private-persona-reply';
const timings = { sttMs: 300, personaMs: 900, ttsFirstChunkMs: 100, ttsMs: 400, totalMs: 1700 };
// The reference line the server sends with each clip. Never part of a report either.
const referenceText = (index: number) => `reference words for clip ${index}`;
const clipAudio = Buffer.from(new Uint8Array(32_000)).toString('base64'); // 1 s of 16 kHz s16le

type TurnAnswer = (call: { provider: BenchProvider; index: number; n: number }) => Reply | Failed | Left;

// A scripted bench: a clock the fakes advance, a log of what happened in order, and answers that a
// test can override per call.
function harness(overrides: { turn?: TurnAnswer; start?: (n: number) => { kind: 'started'; state: string; remainingMs: number } | Failed | Left; play?: () => void; ended?: () => Promise<void>; turnMs?: (n: number) => number } = {}) {
  let clock = 0;
  const log: string[] = [];
  const turns: { provider: BenchProvider; index: number; state: string }[] = [];
  const starts: BenchScenario[] = [];
  const sleeps: number[] = [];
  let heldIndex = -1;
  let turnCount = 0;
  let stateSeq = 0;
  const api: BenchApi = {
    start: jest.fn(async (scenario: BenchScenario) => {
      starts.push(scenario);
      log.push(`start:${scenario}`);
      const answer = overrides.start?.(starts.length) ?? { kind: 'started' as const, state: `s${(stateSeq += 1)}`, remainingMs: 600_000 };
      return answer;
    }),
    clip: jest.fn(async (_state: string, index: number) => {
      heldIndex = index;
      log.push(`clip:${index}`);
      return { kind: 'clip' as const, audio: clipAudio, bytes: 32_000, text: referenceText(index) };
    }),
    warm: jest.fn(async () => {
      log.push('warm');
    }),
    turn: jest.fn(async ({ state, provider }) => {
      log.push(`turn:${provider}`);
      turns.push({ provider, index: heldIndex, state });
      turnCount += 1;
      clock += overrides.turnMs?.(turnCount) ?? 2000; // the request takes 2 s
      const scripted = overrides.turn?.({ provider, index: heldIndex, n: turnCount });
      if (scripted) return scripted;
      return {
        kind: 'reply' as const,
        transcript: referenceText(heldIndex),
        reply: PRIVATE_REPLY,
        state: `s${(stateSeq += 1)}`,
        remainingMs: 500_000,
        audio: new Uint8Array(48_000),
        timings,
      };
    }),
  };
  const player: PcmPlayer = {
    resume: jest.fn(async () => undefined),
    close: jest.fn(async () => undefined),
    play: jest.fn(async () => {
      overrides.play?.();
      clock += 50; // decoding and scheduling take 50 ms
      log.push('play');
      const ended = overrides.ended?.() ?? Promise.resolve().then(() => {
        log.push('ended');
      });
      return { startedAtMs: clock, outputLatencyMs: 20, durationMs: 1000, ended };
    }),
  };
  const options: RunOptions = {
    client: 'device',
    api,
    player,
    now: () => clock,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      log.push(`sleep:${ms}`);
    },
  };
  return { api, player, options, log, turns, starts, sleeps };
}

const providerTurns = (turns: { provider: BenchProvider }[]) => turns.map((turn) => turn.provider);

describe('protocol order', () => {
  it('runs Google then Deepgram on a device, and Deepgram then Google on the web', () => {
    expect(providerOrder('device')).toEqual(['google', 'deepgram']);
    expect(providerOrder('web')).toEqual(['deepgram', 'google']);
  });

  it.each(['device', 'web'] as const)('finishes every turn of the first provider before the second on %s', async (client) => {
    const { options, turns } = harness();
    const report = await runBench({ ...options, client });
    const [first, second] = providerOrder(client);
    expect(providerTurns(turns)).toEqual([...Array(31).fill(first), ...Array(31).fill(second)]);
    expect(report.order).toEqual([first, second]);
    expect(report.providers.map((p) => p.provider)).toEqual([first, second]);
  });
});

describe('warm-up and timed turns', () => {
  it('times 30 turns per provider after one untimed warm-up turn', async () => {
    const { options, api } = harness();
    const report = await runBench(options);
    expect(api.turn).toHaveBeenCalledTimes(62);
    expect(report.outcome).toBe('complete');
    for (const provider of report.providers) {
      expect(provider.n).toBe(30);
      expect(provider.latenciesMs).toHaveLength(30);
      expect(provider.complete).toBe(true);
    }
  });

  it('refuses fewer than 30 timed turns', async () => {
    const { options } = harness();
    await expect(runBench({ ...options, timedTurns: 29 })).rejects.toThrow(RangeError);
    expect(PROTOCOL.minTimedTurns).toBe(30);
  });

  it('can time more than 30 turns', async () => {
    const { options } = harness();
    const report = await runBench({ ...options, timedTurns: 32 });
    expect(report.providers.map((p) => p.n)).toEqual([32, 32]);
  });

  it('leaves a slow warm-up turn out of the numbers', async () => {
    // Turn 1 and turn 32 are the two warm-ups.
    const { options } = harness({ turnMs: (n) => (n === 1 || n === 32 ? 60_000 : 2000) });
    const report = await runBench(options);
    for (const provider of report.providers) expect(provider.latency).toEqual({ n: 30, p50: 2070, p95: 2070 });
  });

  it('starts each provider with the same clip sequence, warm-up on clip 0', async () => {
    const { options, turns } = harness();
    await runBench(options);
    const indices = turns.map((turn) => turn.index);
    const expected = Array.from({ length: 31 }, (_, i) => i % BENCH_CLIP_COUNT);
    expect(indices.slice(0, 31)).toEqual(expected);
    expect(indices.slice(31)).toEqual(expected);
  });
});

describe('timing', () => {
  it('measures from just before the request to the player start plus output latency', async () => {
    const { options } = harness();
    const report = await runBench(options);
    // 2 000 ms request + 50 ms to start the player + 20 ms output latency.
    expect(report.providers[0].latency).toEqual({ n: 30, p50: 2070, p95: 2070 });
    expect(report.providers[0].responseMs).toEqual({ p50: 2000, p95: 2000 });
    // Network and gateway: the response time less the server's own total.
    expect(report.providers[0].networkMs).toEqual({ p50: 300, p95: 300 });
    expect(report.providers[0].outputLatencyP50Ms).toBe(20);
    expect(report.providers[0].stageP50Ms).toEqual({ stt: 300, persona: 900, ttsFirstChunk: 100, tts: 400, total: 1700 });
  });

  it('refreshes the sign-in before the clock starts, never inside the timed call', async () => {
    const { options, log } = harness();
    await runBench(options);
    const turnAt = log.indexOf('turn:google');
    expect(log[turnAt - 1]).toBe('warm');
  });

  it('plays each reply to the end, then waits 2 s before the next turn', async () => {
    const { options, log } = harness();
    await runBench(options);
    const firstTurn = log.indexOf('turn:google');
    const nextTurn = log.indexOf('turn:google', firstTurn + 1);
    // The playback deadline is armed alongside the end of playback; leave it out of the sequence.
    const deadline = `sleep:${1000 + PROTOCOL.playbackGraceMs}`;
    expect(log.slice(firstTurn, nextTurn).filter((entry) => entry !== deadline)).toEqual([
      'turn:google',
      'play',
      'ended',
      `sleep:${PROTOCOL.gapMs}`,
      'clip:1',
      'warm',
    ]);
    expect(PROTOCOL.gapMs).toBe(2000);
  });

  it('moves on when the player never reports the end, after the clip length plus a grace period', async () => {
    const { options, sleeps } = harness({ ended: () => new Promise<void>(() => undefined) });
    const report = await runBench(options);
    expect(report.providers[0].n).toBe(30);
    expect(sleeps).toContain(1000 + PROTOCOL.playbackGraceMs);
  });

  it('records a missing output latency as unknown rather than zero', async () => {
    const { options, player } = harness();
    let clock = 0;
    (player.play as jest.Mock).mockImplementation(async () => ({ startedAtMs: (clock += 1), outputLatencyMs: null, durationMs: 10, ended: Promise.resolve() }));
    const report = await runBench(options);
    expect(report.providers[0].outputLatencyP50Ms).toBeNull();
  });
});

describe('sessions', () => {
  it('uses non-crisis scenarios only, a fresh session per provider', async () => {
    const { options, starts } = harness();
    await runBench(options);
    expect(starts).toEqual(['routine_intake', 'routine_intake']);
    for (const scenario of starts) expect(['routine_intake', 'resistant_client']).toContain(scenario);
  });

  it('starts a new session when less than 60 s remain, alternating the scenario', async () => {
    const { options, starts, turns } = harness({
      turn: ({ n }) =>
        n === 5
          ? { kind: 'reply', transcript: '', reply: PRIVATE_REPLY, state: 'low', remainingMs: 59_999, audio: new Uint8Array(4), timings }
          : undefined as unknown as Reply,
    });
    const report = await runBench(options);
    expect(starts.slice(0, 2)).toEqual(['routine_intake', 'resistant_client']);
    expect(turns[5].state).not.toBe('low');
    expect(report.providers[0].sessions).toBe(2);
    expect(report.providers[0].n).toBe(30);
  });

  it('keeps the session when exactly 60 s remain', async () => {
    const { options, starts } = harness({
      turn: ({ n }) =>
        n === 5
          ? { kind: 'reply', transcript: '', reply: PRIVATE_REPLY, state: 'edge', remainingMs: 60_000, audio: new Uint8Array(4), timings }
          : undefined as unknown as Reply,
    });
    await runBench(options);
    expect(starts).toHaveLength(2);
  });

  it.each(['session_time_limit', 'turn_limit_reached', 'state_invalid', 'session_expired'])(
    'starts a new session after %s without counting a provider failure',
    async (code) => {
      const { options, starts } = harness({ turn: ({ n }) => (n === 4 ? { kind: 'failed', code } : (undefined as unknown as Reply)) });
      const report = await runBench(options);
      expect(starts.slice(0, 2)).toEqual(['routine_intake', 'resistant_client']);
      expect(report.providers[0].failureCount).toBe(0);
      expect(report.providers[0].setupFailures).toEqual({ [code]: 1 });
      expect(report.providers[0].n).toBe(30);
    },
  );
});

describe('failures', () => {
  it('counts a failed timed turn by code, and still collects 30 timed turns', async () => {
    const { options, api } = harness({
      turn: ({ n }) => (n === 3 || n === 9 ? { kind: 'failed', code: 'http_503' } : n === 12 ? { kind: 'failed', code: 'client_timeout' } : (undefined as unknown as Reply)),
    });
    const report = await runBench(options);
    expect(report.providers[0].failures).toEqual({ http_503: 2, client_timeout: 1 });
    expect(report.providers[0].failureCount).toBe(3);
    expect(report.providers[0].n).toBe(30);
    expect(report.providers[1].failureCount).toBe(0);
    expect(api.turn).toHaveBeenCalledTimes(65);
  });

  it('counts a failed warm-up turn as a setup failure, not a timed one', async () => {
    const { options } = harness({ turn: ({ n }) => (n === 1 ? { kind: 'failed', code: 'http_504' } : (undefined as unknown as Reply)) });
    const report = await runBench(options);
    expect(report.providers[0].failureCount).toBe(0);
    expect(report.providers[0].setupFailures).toEqual({ http_504: 1 });
    expect(report.providers[0].n).toBe(30);
  });

  it('counts a reply that could not be played', async () => {
    const { options, player } = harness();
    const play = player.play as jest.Mock;
    const real = play.getMockImplementation()!;
    let calls = 0;
    play.mockImplementation(async (pcm: Uint8Array) => {
      calls += 1;
      if (calls === 4) throw new Error('private player detail');
      return real(pcm);
    });
    const report = await runBench(options);
    expect(report.providers[0].failures).toEqual({ playback_failed: 1 });
    expect(JSON.stringify(report)).not.toContain('private player detail');
  });

  it('gives up on a provider after too many failures and goes on to the next', async () => {
    const { options, api } = harness({ turn: ({ provider }) => (provider === 'google' ? { kind: 'failed', code: 'http_503' } : (undefined as unknown as Reply)) });
    const report = await runBench(options);
    expect(report.outcome).toBe('stopped');
    expect(report.providers[0]).toMatchObject({ provider: 'google', n: 0, complete: false });
    // Warm-up failures count toward the limit too.
    expect(report.providers[0].failureCount + Object.values(report.providers[0].setupFailures).reduce((a, b) => a + b, 0)).toBe(PROTOCOL.maxFailures);
    expect(report.providers[1]).toMatchObject({ provider: 'deepgram', n: 30, complete: true });
    expect((api.turn as jest.Mock).mock.calls.length).toBe(PROTOCOL.maxFailures + 31);
  });

  it('gives up when new sessions keep ending at once', async () => {
    const { options } = harness({ turn: ({ provider }) => (provider === 'google' ? { kind: 'failed', code: 'turn_limit_reached' } : (undefined as unknown as Reply)) });
    const report = await runBench(options);
    expect(report.providers[0]).toMatchObject({ n: 0, complete: false });
    expect(report.providers[1]).toMatchObject({ n: 30, complete: true });
  });

  it('records a refused start and tries again', async () => {
    const { options, starts } = harness({
      start: (n) => (n === 1 ? { kind: 'failed', code: 'start_failed' } : { kind: 'started', state: `s-start-${n}`, remainingMs: 600_000 }),
    });
    const report = await runBench(options);
    expect(starts.length).toBe(3);
    expect(report.providers[0].setupFailures).toEqual({ start_failed: 1 });
    expect(report.providers[0].n).toBe(30);
  });
});

describe('stopping', () => {
  it('stops at once when the sign-in or access screens take over', async () => {
    const { options, api } = harness({ turn: ({ n }) => (n === 6 ? { kind: 'left' } : (undefined as unknown as Reply)) });
    const report = await runBench(options);
    expect(report.outcome).toBe('left');
    expect(api.turn).toHaveBeenCalledTimes(6);
    expect(report.providers).toHaveLength(1);
    expect(report.providers[0].n).toBe(5 - 1);
  });

  it('stops when cancelled, keeping what was measured', async () => {
    const { options, api } = harness();
    let cancel = false;
    (api.turn as jest.Mock).mockName('turn');
    const progress: number[] = [];
    const report = await runBench({
      ...options,
      isCancelled: () => cancel,
      onProgress: (p) => {
        progress.push(p.timed);
        if (p.timed === 10) cancel = true;
      },
    });
    expect(report.outcome).toBe('cancelled');
    expect(report.providers[0].n).toBe(10);
  });

  it('reports progress per provider', async () => {
    const { options } = harness();
    const seen: string[] = [];
    await runBench({ ...options, onProgress: (p) => seen.push(`${p.provider}:${p.phase}:${p.timed}/${p.target}`) });
    expect(seen[0]).toBe('google:warm-up:0/30');
    expect(seen).toContain('google:timed:29/30');
    expect(seen.at(-1)).toBe('deepgram:done:30/30');
  });
});

describe('results hold numbers and codes only (T6, L3)', () => {
  it('scores each transcript against the reference line sent with its clip', async () => {
    const { options } = harness({
      turn: ({ provider, index }) =>
        provider === 'deepgram'
          ? { kind: 'reply', transcript: `${referenceText(index)} extra`, reply: PRIVATE_REPLY, state: 'x', remainingMs: 500_000, audio: new Uint8Array(4), timings }
          : (undefined as unknown as Reply),
    });
    const report = await runBench(options);
    expect(report.providers[0].wer).toBe(0);
    expect(report.providers[1].wer).toBeGreaterThan(0);
  });

  it('counts audio seconds in and characters out', async () => {
    const { options } = harness();
    const report = await runBench(options);
    expect(report.providers[0].audioSecondsIn).toBe(30);
    expect(report.providers[0].charsOut).toBe(30 * PRIVATE_REPLY.length);
  });

  it('never carries a transcript, a reply or audio', async () => {
    const { options } = harness();
    const report: BenchReport = await runBench(options);
    const json = JSON.stringify(report);
    expect(json).not.toContain(PRIVATE_REPLY);
    expect(json).not.toContain('reference words');
    expect(json).not.toContain(clipAudio.slice(0, 16));
    // Every leaf is a number, a boolean, null or a short code.
    const leaves: unknown[] = [];
    const walk = (value: unknown) => {
      if (value && typeof value === 'object') Object.values(value).forEach(walk);
      else leaves.push(value);
    };
    walk(report);
    for (const leaf of leaves) {
      if (typeof leaf === 'string') expect(leaf).toMatch(/^[a-z0-9_-]{1,40}$/);
      else expect(['number', 'boolean'].includes(typeof leaf) || leaf === null).toBe(true);
    }
  });

  it('writes nothing to the console', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => jest.spyOn(console, method).mockImplementation(() => undefined));
    const { options } = harness({ turn: ({ n }) => (n === 3 ? { kind: 'failed', code: 'http_503' } : (undefined as unknown as Reply)) });
    await runBench(options);
    for (const spy of spies) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
  });
});
