import { createContextPlayer, type AudioContextLike, type AudioSourceLike } from '../../src/bench/contextPlayer';

function fakeContext(overrides: Partial<{ state: string; outputLatency: number }> = {}) {
  const sources: (AudioSourceLike & { start: jest.Mock })[] = [];
  const buffers: { channels: number; length: number; rate: number; data?: Float32Array }[] = [];
  const context = {
    state: overrides.state ?? 'running',
    destination: { kind: 'speakers' },
    outputLatency: overrides.outputLatency,
    resume: jest.fn(async () => undefined),
    close: jest.fn(async () => undefined),
    createBuffer: jest.fn((channels: number, length: number, rate: number) => {
      const record: (typeof buffers)[number] = { channels, length, rate };
      buffers.push(record);
      return { copyToChannel: (data: Float32Array) => void (record.data = data) };
    }),
    createBufferSource: jest.fn(() => {
      const source = { buffer: null, onended: null, connect: jest.fn(), start: jest.fn() } as AudioSourceLike & { start: jest.Mock };
      sources.push(source);
      return source;
    }),
  };
  return { context: context as AudioContextLike & typeof context, sources, buffers };
}

const pcm = new Uint8Array([0x00, 0x40, 0x00, 0xc0]); // 0.5, -0.5

describe('context player', () => {
  it('plays 24 kHz mono speech from memory and reports when it started', async () => {
    const { context, sources, buffers } = fakeContext({ outputLatency: 0.025 });
    const player = createContextPlayer(context, () => 1234);
    const playback = await player.play(pcm);
    expect(buffers).toEqual([{ channels: 1, length: 2, rate: 24_000, data: new Float32Array([0.5, -0.5]) }]);
    expect(sources[0].connect).toHaveBeenCalledWith(context.destination);
    expect(sources[0].start).toHaveBeenCalledTimes(1);
    expect(playback).toMatchObject({ startedAtMs: 1234, outputLatencyMs: 25, durationMs: (2 / 24_000) * 1000 });
  });

  it('reads the clock after the source starts', async () => {
    const { context, sources } = fakeContext();
    const now = jest.fn(() => (sources[0]?.start.mock.calls.length ? 2 : 1));
    const playback = await createContextPlayer(context, now).play(pcm);
    expect(playback.startedAtMs).toBe(2);
  });

  it('resolves `ended` when the source finishes', async () => {
    const { context, sources } = fakeContext();
    const playback = await createContextPlayer(context, () => 0).play(pcm);
    let done = false;
    void playback.ended.then(() => (done = true));
    sources[0].onended?.();
    await playback.ended;
    expect(done).toBe(true);
  });

  it.each([undefined, 0, Number.NaN, -1])('reports output latency %p as unknown', async (outputLatency) => {
    const { context } = fakeContext({ outputLatency });
    const playback = await createContextPlayer(context, () => 0).play(pcm);
    expect(playback.outputLatencyMs).toBeNull();
  });

  it('resumes only a suspended context, and closes it', async () => {
    const running = fakeContext();
    await createContextPlayer(running.context, () => 0).resume();
    expect(running.context.resume).not.toHaveBeenCalled();
    const suspended = fakeContext({ state: 'suspended' });
    const player = createContextPlayer(suspended.context, () => 0);
    await player.resume();
    await player.close();
    expect(suspended.context.resume).toHaveBeenCalledTimes(1);
    expect(suspended.context.close).toHaveBeenCalledTimes(1);
  });

  it('refuses a partial sample', async () => {
    const { context } = fakeContext();
    await expect(createContextPlayer(context, () => 0).play(new Uint8Array(3))).rejects.toThrow(RangeError);
  });
});

describe('native player', () => {
  it('plays through react-native-audio-api', async () => {
    const made: unknown[] = [];
    jest.isolateModules(() => {
      jest.doMock('react-native-audio-api', () => ({
        AudioContext: jest.fn(function (this: unknown) {
          const { context } = fakeContext({ outputLatency: 0.01 });
          made.push(context);
          return context;
        }),
      }));
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { createPcmPlayer } = require('../../src/bench/pcmPlayer') as typeof import('../../src/bench/pcmPlayer');
      void createPcmPlayer(() => 7)
        .play(pcm)
        .then((playback) => made.push(playback.startedAtMs));
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(made).toHaveLength(2);
    expect(made[1]).toBe(7);
  });
});
