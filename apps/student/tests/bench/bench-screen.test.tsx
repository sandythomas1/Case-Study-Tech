import { fireEvent, render, screen } from '@testing-library/react-native';
import { BENCH_MARKER, BenchScreen, type BenchDeps } from '../../src/bench/BenchScreen';
import type { BenchApi, PcmPlayer } from '../../src/bench/types';

// The screen's default player and session are never used here: every test passes its own.
jest.mock('react-native-audio-api', () => ({ AudioContext: jest.fn() }));
jest.mock('../../src/auth/runtime', () => ({ session: {} }));

const clipAudio = Buffer.from(new Uint8Array(32_000)).toString('base64');
const timings = { sttMs: 300, personaMs: 900, ttsFirstChunkMs: 100, ttsMs: 400, totalMs: 1700 };

function deps(overrides: Partial<BenchDeps> = {}) {
  let clock = 0;
  let held = 0;
  const api: BenchApi = {
    start: async () => ({ kind: 'started', state: 's', remainingMs: 600_000 }),
    clip: async (_s, index) => ((held = index), { kind: 'clip', audio: clipAudio, bytes: 32_000, text: `reference line ${index}` }),
    warm: async () => undefined,
    turn: async () => {
      clock += 1000;
      return { kind: 'reply', transcript: `reference line ${held}`, reply: 'private-reply', state: 's', remainingMs: 500_000, audio: new Uint8Array(2), timings };
    },
  };
  const player: PcmPlayer = {
    resume: jest.fn(async () => undefined),
    close: jest.fn(async () => undefined),
    play: async () => ({ startedAtMs: clock + 10, outputLatencyMs: null, durationMs: 1, ended: Promise.resolve() }),
  };
  const value: BenchDeps = {
    client: 'web',
    createApi: () => api,
    createPlayer: jest.fn(() => player),
    networkType: async () => 'wifi',
    now: () => clock,
    sleep: async () => undefined,
    ...overrides,
  };
  return { value, player };
}

describe('speech bench screen', () => {
  it('creates and resumes the player inside the Start press', async () => {
    const { value, player } = deps();
    await render(<BenchScreen deps={value} />);
    expect(screen.getByTestId(BENCH_MARKER)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Start bench' }));
    expect(value.createPlayer).toHaveBeenCalledTimes(1);
    expect(player.resume).toHaveBeenCalledTimes(1);
  });

  it('shows the p50 and p95 per provider and the results as numbers and codes', async () => {
    const { value, player } = deps();
    await render(<BenchScreen deps={value} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Start bench' }));
    const results = await screen.findByTestId('bench-results', {}, { timeout: 5000 });
    expect(screen.getByText('deepgram: n 30, p50 1010 ms, p95 1010 ms, WER 0, failed 0')).toBeTruthy();
    const json = String(results.props.children);
    expect(JSON.parse(json)).toMatchObject({ network: 'wifi', client: 'web', outcome: 'complete' });
    expect(json).not.toContain('private-reply');
    expect(player.close).toHaveBeenCalled();
  });

  it('says so, by code, when there is no audio output', async () => {
    const { value } = deps({ createPlayer: () => { throw new Error('private detail'); } });
    await render(<BenchScreen deps={value} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Start bench' }));
    expect(screen.getByText('Bench stopped: no_audio_output')).toBeTruthy();
  });
});
