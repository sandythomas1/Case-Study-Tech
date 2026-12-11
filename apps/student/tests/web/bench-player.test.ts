import { createPcmPlayer } from '../../src/bench/pcmPlayer.web';

describe('web player', () => {
  const original = (globalThis as { AudioContext?: unknown }).AudioContext;
  afterEach(() => {
    (globalThis as { AudioContext?: unknown }).AudioContext = original;
  });

  it('opens an interactive Web Audio context and reports its output latency', async () => {
    const options: unknown[] = [];
    (globalThis as { AudioContext?: unknown }).AudioContext = jest.fn(function (opts: unknown) {
      options.push(opts);
      return {
        state: 'running',
        destination: {},
        outputLatency: 0.04,
        resume: async () => undefined,
        close: async () => undefined,
        createBuffer: () => ({ copyToChannel: () => undefined }),
        createBufferSource: () => ({ buffer: null, onended: null, connect: () => undefined, start: () => undefined }),
      };
    });
    const playback = await createPcmPlayer(() => 5).play(new Uint8Array(4));
    expect(options).toEqual([{ latencyHint: 'interactive' }]);
    expect(playback).toMatchObject({ startedAtMs: 5, outputLatencyMs: 40 });
  });

  it('says so when the browser has no Web Audio', () => {
    delete (globalThis as { AudioContext?: unknown }).AudioContext;
    expect(() => createPcmPlayer()).toThrow('no Web Audio');
  });
});
