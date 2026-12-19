import type { VoiceTurnSent } from '../src/voice/voiceTurnApi';
import {
  createLiveVoice,
  type AudioContextLike,
  type LiveVoiceDeps,
  type PlaybackSourceLike,
  type ProcessorLike,
  type StreamLike,
} from '../src/voice/liveVoice';
import {
  createTurnDetector,
  downsample,
  floatToPcm16,
  fromBase64,
  pcm16ToFloat32,
  toBase64,
  TURN_DETECTOR_DEFAULTS,
} from '../src/voice/pcmAudio';
import type { VoiceReplyAudio, VoiceTurnResult } from '../src/voice/port';

// The live voice adapter (#219) against a stand-in browser: a fake microphone stream, a fake Web
// Audio context whose processor the test feeds frames, and a spy transport. No real audio is used.

const RATE = 16_000;
const FRAME = 1_600; // 100 ms at 16 kHz
const loud = () => new Float32Array(FRAME).fill(0.2);
const quiet = () => new Float32Array(FRAME);

class FakeTrack {
  enabled = true;
  stopped = false;
  stop() {
    this.stopped = true;
  }
}

class FakeSource implements PlaybackSourceLike {
  buffer: unknown = null;
  onended: (() => void) | null = null;
  started = false;
  stopped = false;
  connect() {
    return undefined;
  }
  start() {
    this.started = true;
  }
  stop() {
    this.stopped = true;
  }
}

class FakeContext implements AudioContextLike {
  readonly sampleRate = RATE;
  state = 'running';
  readonly destination = {};
  closed = false;
  processor: ProcessorLike | undefined;
  sources: FakeSource[] = [];
  disconnected = 0;
  async resume() {
    this.state = 'running';
  }
  async close() {
    this.closed = true;
  }
  createMediaStreamSource() {
    return { connect: () => undefined, disconnect: () => void (this.disconnected += 1) };
  }
  createScriptProcessor() {
    this.processor = { onaudioprocess: null, connect: () => undefined, disconnect: () => void (this.disconnected += 1) };
    return this.processor;
  }
  createBuffer() {
    return { copyToChannel: () => undefined };
  }
  createBufferSource() {
    const source = new FakeSource();
    this.sources.push(source);
    return source;
  }
  feed(frame: Float32Array) {
    this.processor?.onaudioprocess?.({ inputBuffer: { getChannelData: () => frame } });
  }
}

type Rig = {
  voice: ReturnType<typeof createLiveVoice>;
  contexts: FakeContext[];
  track: FakeTrack;
  sent: { state: string; audio: string }[];
  context(): FakeContext;
};

function rig(overrides: Partial<LiveVoiceDeps> = {}, answer?: VoiceTurnSent): Rig {
  const contexts: FakeContext[] = [];
  const track = new FakeTrack();
  const sent: { state: string; audio: string }[] = [];
  const stream: StreamLike = { getTracks: () => [track] };
  const reply: VoiceTurnSent = answer ?? {
    kind: 'reply',
    heard: 'Synthetic words.',
    reply: 'A synthetic reply.',
    state: 'state-2',
    remainingMs: 500_000,
    warning: false,
    audio: new Uint8Array([0, 0, 1, 0]),
  };
  const voice = createLiveVoice({
    send: async (state, audio) => {
      sent.push({ state, audio });
      return reply;
    },
    getUserMedia: async () => stream,
    permission: async () => 'prompt',
    createContext: () => {
      const context = new FakeContext();
      contexts.push(context);
      return context;
    },
    online: () => true,
    ...overrides,
  });
  return { voice, contexts, track, sent, context: () => contexts[contexts.length - 1]! };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

// Says one short sentence: speech, then enough quiet to end the turn.
function speak(context: FakeContext, speechFrames = 5) {
  for (let i = 0; i < speechFrames; i += 1) context.feed(loud());
  for (let i = 0; i < 13; i += 1) context.feed(quiet());
}

async function oneTurn(target: Rig): Promise<VoiceTurnResult> {
  const onSent = jest.fn();
  const turn = target.voice.takeTurn('state-1', { signal: new AbortController().signal, onSent });
  await flush();
  speak(target.context());
  const result = await turn;
  expect(onSent).toHaveBeenCalledTimes(1);
  return result;
}

describe('pcm helpers', () => {
  it('averages 48 kHz down to 16 kHz and keeps a lower rate as is', () => {
    expect(Array.from(downsample(Float32Array.from([0, 0.3, 0.6, 0.3, 0.3, 0.3]), 48_000))).toEqual([
      expect.closeTo(0.3),
      expect.closeTo(0.3),
    ]);
    expect(downsample(Float32Array.from([0.5]), 16_000)).toEqual(Float32Array.from([0.5]));
  });

  it('round-trips 16-bit PCM and base64, clipping out-of-range samples', () => {
    const bytes = floatToPcm16(Float32Array.from([0, 0.5, -0.5, 2, -2]));
    expect(bytes.length).toBe(10);
    const back = pcm16ToFloat32(fromBase64(toBase64(bytes)));
    expect(Array.from(back).map((v) => Math.round(v * 100) / 100)).toEqual([0, 0.5, -0.5, 1, -1]);
    expect(() => pcm16ToFloat32(new Uint8Array(3))).toThrow(RangeError);
  });
});

describe('turn detector', () => {
  it('waits through quiet, then ends a turn after about a second of quiet following speech', () => {
    const detector = createTurnDetector();
    expect(detector.push(quiet())).toBe('waiting');
    expect(detector.push(loud())).toBe('waiting');
    expect(detector.push(loud())).toBe('waiting');
    expect(detector.push(loud())).toBe('speaking');
    const outcomes = Array.from({ length: 12 }, () => detector.push(quiet()));
    expect(outcomes.slice(0, 11).every((o) => o === 'speaking')).toBe(true);
    expect(outcomes[11]).toBe('done');
    // The 300 ms preroll keeps the start of speech (the three loud frames), then the trailing quiet.
    expect(detector.audio().length).toBe(FRAME * (3 + 12));
  });

  it('ignores a click shorter than the minimum speech length', () => {
    const detector = createTurnDetector();
    detector.push(loud());
    expect(detector.push(quiet())).toBe('waiting');
    expect(detector.push(quiet())).toBe('waiting');
  });

  it('ends a turn at the length limit even without a pause', () => {
    const detector = createTurnDetector({ ...TURN_DETECTOR_DEFAULTS, maxTurnMs: 1_000 });
    const outcomes = Array.from({ length: 12 }, () => detector.push(loud()));
    expect(outcomes).toContain('done');
  });
});

describe('live voice adapter', () => {
  it('is live, not a demo, and reports the connection from the device', async () => {
    expect(rig().voice.demo).toBe(false);
    await expect(rig().voice.checkConnection()).resolves.toBe('ready');
    await expect(rig({ online: () => false }).voice.checkConnection()).resolves.toBe('unavailable');
  });

  it.each([
    ['granted', 'granted'],
    ['denied', 'denied'],
    ['prompt', 'unknown'],
    ['unknown', 'unknown'],
  ] as const)('reads a %s permission without asking as %s', async (state, expected) => {
    const target = rig({ permission: async () => state });
    await expect(target.voice.checkMicrophone()).resolves.toBe(expected);
    expect(target.contexts).toHaveLength(0);
  });

  it.each([
    ['NotAllowedError', 'denied'],
    ['SecurityError', 'denied'],
    ['NotFoundError', 'unusable'],
    ['NotReadableError', 'unusable'],
  ])('maps a %s from the microphone prompt to %s', async (name, expected) => {
    const target = rig({ getUserMedia: async () => Promise.reject(Object.assign(new Error('x'), { name })) });
    await expect(target.voice.requestMicrophone()).resolves.toBe(expected);
  });

  it('sends one spoken turn as 16 kHz PCM with the held state, and hands back the reply and its speech', async () => {
    const target = rig();
    await expect(target.voice.requestMicrophone()).resolves.toBe('granted');

    const result = await oneTurn(target);

    expect(target.sent).toHaveLength(1);
    expect(target.sent[0]?.state).toBe('state-1');
    const audio = fromBase64(target.sent[0]!.audio);
    expect(audio.length % 2).toBe(0);
    expect(audio.length).toBeGreaterThan(FRAME * 2 * 5);
    expect(result).toMatchObject({ kind: 'reply', heard: 'Synthetic words.', reply: 'A synthetic reply.', state: 'state-2' });
    expect(result.kind === 'reply' && result.audio).toBeTruthy();
  });

  it('opens the microphone on the first turn when it was granted earlier', async () => {
    const target = rig();
    const result = await oneTurn(target);
    expect(result.kind).toBe('reply');
    expect(target.contexts).toHaveLength(1);
  });

  it('passes non-reply outcomes through unchanged', async () => {
    const target = rig({}, { kind: 'conduct-ended' });
    await expect(oneTurn(target)).resolves.toEqual({ kind: 'conduct-ended' });
  });

  it('gives no reply audio when the server sent none', async () => {
    const target = rig({}, { kind: 'reply', heard: 'h', reply: 'r', state: 's', remainingMs: 1, warning: false, audio: undefined });
    const result = await oneTurn(target);
    expect(result.kind === 'reply' && result.audio).toBeUndefined();
  });

  it('cancels a listen on abort, sending nothing', async () => {
    const target = rig();
    const stop = new AbortController();
    const onSent = jest.fn();
    const turn = target.voice.takeTurn('state-1', { signal: stop.signal, onSent });
    await flush();
    target.context().feed(loud());
    stop.abort();
    await expect(turn).resolves.toEqual({ kind: 'cancelled' });
    expect(onSent).not.toHaveBeenCalled();
    expect(target.sent).toHaveLength(0);
  });

  it('hears nothing while muted, and disables the microphone track', async () => {
    const target = rig();
    await target.voice.requestMicrophone();
    target.voice.setMuted(true);
    expect(target.track.enabled).toBe(false);
    const stop = new AbortController();
    const turn = target.voice.takeTurn('state-1', { signal: stop.signal, onSent: jest.fn() });
    await flush();
    speak(target.context());
    stop.abort();
    await expect(turn).resolves.toEqual({ kind: 'cancelled' });
    expect(target.sent).toHaveLength(0);
    target.voice.setMuted(false);
    expect(target.track.enabled).toBe(true);
  });

  it('is interrupted when the microphone cannot be opened mid-session', async () => {
    const target = rig({ getUserMedia: async () => Promise.reject(Object.assign(new Error('x'), { name: 'NotReadableError' })) });
    await expect(target.voice.takeTurn('s', { signal: new AbortController().signal, onSent: jest.fn() })).resolves.toEqual({
      kind: 'interrupted',
    });
  });

  it('plays a reply to the end, and stops it at once on abort', async () => {
    const target = rig();
    const result = await oneTurn(target);
    const audio = (result as { audio: VoiceReplyAudio }).audio;

    const played = target.voice.speak(audio, { signal: new AbortController().signal });
    await flush();
    const source = target.context().sources[0]!;
    expect(source.started).toBe(true);
    source.onended?.();
    await expect(played).resolves.toBe('spoken');

    const stop = new AbortController();
    const cut = target.voice.speak(audio, { signal: stop.signal });
    await flush();
    stop.abort();
    await expect(cut).resolves.toBe('unavailable');
    expect(target.context().sources[1]?.stopped).toBe(true);
  });

  it('cannot play audio it did not make', async () => {
    const target = rig();
    await expect(target.voice.speak({} as VoiceReplyAudio, { signal: new AbortController().signal })).resolves.toBe('unavailable');
  });

  it('release() stops listening, frees the microphone and closes the audio context; the next turn reopens it', async () => {
    const target = rig();
    await target.voice.requestMicrophone();
    const turn = target.voice.takeTurn('s', { signal: new AbortController().signal, onSent: jest.fn() });
    await flush();

    target.voice.release();

    await expect(turn).resolves.toEqual({ kind: 'cancelled' });
    expect(target.track.stopped).toBe(true);
    expect(target.contexts[0]?.closed).toBe(true);
    expect(target.contexts[0]?.disconnected).toBe(2);
    await expect(oneTurn(target)).resolves.toMatchObject({ kind: 'reply' });
    expect(target.contexts).toHaveLength(2);
  });

  // The microphone can take a while to open: the browser may be asking for it.
  function slowMicrophone() {
    const tracks: FakeTrack[] = [];
    const opened: (() => void)[] = [];
    const target = rig({
      getUserMedia: () =>
        new Promise<StreamLike>((resolve) => {
          const track = new FakeTrack();
          tracks.push(track);
          opened.push(() => resolve({ getTracks: () => [track] }));
        }),
    });
    return { target, tracks, opened };
  }

  it('hears and sends nothing when the turn was stopped while the microphone was still opening', async () => {
    const { target, opened } = slowMicrophone();
    const stop = new AbortController();
    const turn = target.voice.takeTurn('s', { signal: stop.signal, onSent: jest.fn() });
    stop.abort();
    opened[0]!();
    await flush();
    speak(target.context());
    await expect(turn).resolves.toEqual({ kind: 'cancelled' });
    expect(target.sent).toEqual([]);
  });

  it('turns off a microphone that opens after release(), and a later turn opens its own', async () => {
    const { target, tracks, opened } = slowMicrophone();
    const stop = new AbortController();
    const first = target.voice.takeTurn('s', { signal: stop.signal, onSent: jest.fn() });
    stop.abort();
    target.voice.release();
    const second = target.voice.takeTurn('s', { signal: new AbortController().signal, onSent: jest.fn() });
    expect(opened).toHaveLength(2);
    opened[0]!();
    await expect(first).resolves.toEqual({ kind: 'cancelled' });
    expect(tracks[0]!.stopped).toBe(true);
    expect(target.contexts).toHaveLength(0);
    opened[1]!();
    await flush();
    speak(target.context());
    await expect(second).resolves.toMatchObject({ kind: 'reply' });
    expect(tracks[1]!.stopped).toBe(false);
  });

  it('shares one opening microphone between turns, even after a cancelled request settles', async () => {
    const { target, opened } = slowMicrophone();
    const stop = new AbortController();
    const first = target.voice.takeTurn('s', { signal: stop.signal, onSent: jest.fn() });
    stop.abort();
    target.voice.release();
    const second = target.voice.requestMicrophone();
    opened[0]!();
    await first;
    // The cancelled request must not clear the newer one, or a third would open another microphone.
    const third = target.voice.requestMicrophone();
    expect(opened).toHaveLength(2);
    opened[1]!();
    await expect(Promise.all([second, third])).resolves.toEqual(['granted', 'granted']);
    expect(target.contexts).toHaveLength(1);
  });

  it.each([
    ['no audio context can be made', 0, () => {
      throw new Error('synthetic');
    }],
    ['the audio context cannot use it', 1, (contexts: FakeContext[]) => {
      const context = new FakeContext();
      context.createMediaStreamSource = () => {
        throw new Error('synthetic');
      };
      contexts.push(context);
      return context;
    }],
  ] as const)('turns off a microphone that opened when %s', async (_, made, createContext) => {
    const contexts: FakeContext[] = [];
    const target = rig({ createContext: () => createContext(contexts) });
    await expect(target.voice.requestMicrophone()).resolves.toBe('unusable');
    expect(target.track.stopped).toBe(true);
    expect(contexts.map((context) => context.closed)).toEqual(Array(made).fill(true));
  });

  it('plays nothing when playback was stopped while the audio was still opening', async () => {
    const { target, opened } = slowMicrophone();
    const turn = target.voice.takeTurn('s', { signal: new AbortController().signal, onSent: jest.fn() });
    opened[0]!();
    await flush();
    speak(target.context());
    const result = await turn;
    const audio = result.kind === 'reply' ? result.audio! : undefined!;
    target.voice.release();
    const stop = new AbortController();
    const played = target.voice.speak(audio, { signal: stop.signal });
    stop.abort();
    opened[1]!();
    await expect(played).resolves.toBe('unavailable');
    expect(target.context().sources).toHaveLength(0);
  });
});
