import type { VoiceTurnSent } from './voiceTurnApi';
import { createTurnDetector, downsample, floatToPcm16, pcm16ToFloat32, REPLY_SAMPLE_RATE, toBase64 } from './pcmAudio';
import type { MicrophoneAccess, TurnOptions, VoicePort, VoiceReplyAudio, VoiceTurnResult } from './port';

// The live voice adapter for the web (Issue 219). It is the one place in the app that captures audio:
// the browser's microphone, through Web Audio, one spoken turn at a time. A turn ends after about a
// second of quiet, goes to the session service as 16 kHz PCM, and the reply comes back as text and
// 24 kHz PCM that plays from memory. Audio and words live only in this turn's memory: nothing is
// logged, stored, cached or sent anywhere but the session service (port.ts, POLICY DAT-1).

// The parts of the browser this adapter uses, so tests can stand in for them.
export type TrackLike = { enabled: boolean; stop(): void };
export type StreamLike = { getTracks(): TrackLike[] };
type NodeLike = { connect(destination: unknown): unknown; disconnect(): void };
export type ProcessorLike = NodeLike & {
  onaudioprocess: ((event: { inputBuffer: { getChannelData(channel: number): Float32Array } }) => void) | null;
};
export type PlaybackSourceLike = {
  buffer: unknown;
  onended: (() => void) | null;
  connect(destination: unknown): unknown;
  start(): void;
  stop(): void;
};
export type AudioContextLike = {
  readonly sampleRate: number;
  readonly state: string;
  readonly destination: unknown;
  resume(): Promise<void>;
  close(): Promise<void>;
  createMediaStreamSource(stream: StreamLike): NodeLike;
  createScriptProcessor(bufferSize: number, inputs: number, outputs: number): ProcessorLike;
  createBuffer(channels: number, length: number, sampleRate: number): { copyToChannel(source: Float32Array, channel: number): void };
  createBufferSource(): PlaybackSourceLike;
};

export type LiveVoiceDeps = Readonly<{
  // Sends one spoken turn to the session service.
  send(state: string, audio: string): Promise<VoiceTurnSent>;
  getUserMedia(constraints: { audio: Record<string, boolean | number> }): Promise<StreamLike>;
  // The microphone permission without asking, where the browser can tell.
  permission(): Promise<'granted' | 'denied' | 'prompt' | 'unknown'>;
  createContext(): AudioContextLike;
  online(): boolean;
}>;

// About 85 ms at 48 kHz: short enough that the end of a turn is heard promptly.
const FRAME_SIZE = 4096;
const MICROPHONE = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
const DENIED = new Set(['NotAllowedError', 'SecurityError', 'PermissionDeniedError']);
const cancelled: VoiceTurnResult = { kind: 'cancelled' };

type Capture = { stream: StreamLike; context: AudioContextLike; nodes: NodeLike[] };

export function createLiveVoice(deps: LiveVoiceDeps): VoicePort {
  let capture: Capture | undefined;
  let opening: Promise<Capture> | undefined;
  // Counts release() calls, so a microphone that opens after one is turned off at once.
  let releases = 0;
  let muted = false;
  // The current listen and playback, so release() and Mute can stop them.
  let onFrame: ((frame: Float32Array) => void) | undefined;
  let stopListening: (() => void) | undefined;
  let stopPlayback: (() => void) | undefined;
  const replies = new WeakMap<object, Uint8Array>();

  function wrap(audio: Uint8Array): VoiceReplyAudio {
    const handle = Object.freeze({});
    replies.set(handle, audio);
    return handle as unknown as VoiceReplyAudio;
  }

  async function open(): Promise<Capture> {
    if (capture) return capture;
    const asked = releases;
    const mine = (opening ??= (async () => {
      const stream = await deps.getUserMedia({ audio: MICROPHONE });
      if (asked !== releases) {
        for (const track of stream.getTracks()) track.stop();
        throw new Error('released');
      }
      for (const track of stream.getTracks()) track.enabled = !muted;
      let context: AudioContextLike | undefined;
      try {
        context = deps.createContext();
        const { sampleRate } = context;
        const source = context.createMediaStreamSource(stream);
        const processor = context.createScriptProcessor(FRAME_SIZE, 1, 1);
        processor.onaudioprocess = (event) => {
          if (muted || !onFrame) return;
          onFrame(downsample(event.inputBuffer.getChannelData(0), sampleRate));
        };
        source.connect(processor);
        // A processor only runs while connected. It writes nothing, so nothing is played back.
        processor.connect(context.destination);
        capture = { stream, context, nodes: [source, processor] };
        return capture;
      } catch (error) {
        // Nothing holds this microphone yet, so release() could never turn it off.
        for (const track of stream.getTracks()) track.stop();
        void context?.close().catch(() => undefined);
        throw error;
      }
    })());
    try {
      return await mine;
    } finally {
      if (opening === mine) opening = undefined;
    }
  }

  function close() {
    const held = capture;
    capture = undefined;
    if (!held) return;
    for (const node of held.nodes) node.disconnect();
    for (const track of held.stream.getTracks()) track.stop();
    void held.context.close().catch(() => undefined);
  }

  // Resolves with what the student said, or `stopped` on an abort, Mute's reset or release().
  function listen(signal: AbortSignal): Promise<Float32Array | 'stopped'> {
    return new Promise((resolve) => {
      const detector = createTurnDetector();
      const finish = (outcome: Float32Array | 'stopped') => {
        onFrame = undefined;
        stopListening = undefined;
        signal.removeEventListener('abort', stop);
        resolve(outcome);
      };
      const stop = () => finish('stopped');
      stopListening = stop;
      signal.addEventListener('abort', stop);
      onFrame = (frame) => {
        if (detector.push(frame) === 'done') finish(detector.audio());
      };
    });
  }

  async function takeTurn(state: string, { signal, onSent }: TurnOptions): Promise<VoiceTurnResult> {
    if (signal.aborted) return cancelled;
    try {
      const { context } = await open();
      if (context.state === 'suspended') await context.resume();
    } catch {
      if (signal.aborted) return cancelled;
      // The microphone went away mid-session (#44): the screen offers to retry or continue in text.
      return { kind: 'interrupted' };
    }
    // Opening can take a while, for example while the browser asks. A turn stopped by then hears nothing.
    if (signal.aborted) return cancelled;
    const heard = await listen(signal);
    if (heard === 'stopped') return cancelled;
    onSent();
    const result = await deps.send(state, toBase64(floatToPcm16(heard)));
    if (result.kind !== 'reply') return result;
    return { ...result, audio: result.audio && result.audio.length > 0 ? wrap(result.audio) : undefined };
  }

  async function speak(audio: VoiceReplyAudio, { signal }: { signal: AbortSignal }): Promise<'spoken' | 'unavailable'> {
    const pcm = replies.get(audio as unknown as object);
    if (!pcm || signal.aborted) return 'unavailable';
    try {
      const context = capture?.context ?? (await open()).context;
      if (context.state === 'suspended') await context.resume();
      if (signal.aborted) return 'unavailable';
      const samples = pcm16ToFloat32(pcm);
      const buffer = context.createBuffer(1, Math.max(1, samples.length), REPLY_SAMPLE_RATE);
      buffer.copyToChannel(samples, 0);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      return await new Promise<'spoken' | 'unavailable'>((resolve) => {
        const settle = (outcome: 'spoken' | 'unavailable') => {
          stopPlayback = undefined;
          signal.removeEventListener('abort', stop);
          resolve(outcome);
        };
        const stop = () => {
          source.onended = null;
          try {
            source.stop();
          } catch {
            // Already stopped.
          }
          settle('unavailable');
        };
        stopPlayback = stop;
        signal.addEventListener('abort', stop);
        source.onended = () => settle('spoken');
        source.start();
      });
    } catch {
      return 'unavailable';
    }
  }

  return {
    demo: false,
    async checkConnection() {
      return deps.online() ? 'ready' : 'unavailable';
    },
    async checkMicrophone(): Promise<MicrophoneAccess> {
      try {
        const state = await deps.permission();
        return state === 'granted' ? 'granted' : state === 'denied' ? 'denied' : 'unknown';
      } catch {
        return 'unknown';
      }
    },
    async requestMicrophone(): Promise<MicrophoneAccess> {
      try {
        await open();
        return 'granted';
      } catch (error) {
        const name = typeof error === 'object' && error !== null && 'name' in error ? String(error.name) : '';
        return DENIED.has(name) ? 'denied' : 'unusable';
      }
    },
    takeTurn,
    speak,
    setMuted(next: boolean) {
      muted = next;
      for (const track of capture?.stream.getTracks() ?? []) track.enabled = !next;
    },
    release() {
      releases += 1;
      opening = undefined;
      stopListening?.();
      stopPlayback?.();
      close();
    },
  };
}

// The live adapter on a browser that can capture audio, or null (native builds, old browsers).
export function createBrowserVoice(send: LiveVoiceDeps['send']): VoicePort | null {
  type Browser = {
    navigator?: {
      onLine?: boolean;
      mediaDevices?: { getUserMedia?: (constraints: unknown) => Promise<StreamLike> };
      permissions?: { query(descriptor: { name: string }): Promise<{ state: string }> };
    };
    AudioContext?: new (options: { latencyHint: 'interactive' }) => AudioContextLike;
  };
  const browser = globalThis as Browser;
  const media = browser.navigator?.mediaDevices;
  const Context = browser.AudioContext;
  if (!media?.getUserMedia || !Context) return null;
  return createLiveVoice({
    send,
    getUserMedia: (constraints) => media.getUserMedia!.call(media, constraints),
    async permission() {
      const status = await browser.navigator?.permissions?.query({ name: 'microphone' });
      const state = status?.state;
      return state === 'granted' || state === 'denied' || state === 'prompt' ? state : 'unknown';
    },
    createContext: () => new Context({ latencyHint: 'interactive' }),
    online: () => browser.navigator?.onLine !== false,
  });
}
