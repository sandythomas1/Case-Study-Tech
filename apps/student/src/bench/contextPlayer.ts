import { pcm16ToFloat32, REPLY_SAMPLE_RATE } from './pcm';
import type { PcmPlayer, Playback } from './types';

// The part of a Web Audio context the bench uses. Both the browser's AudioContext and
// react-native-audio-api's (decision D-4) provide it. Output only: no input node is ever made (T3).
export type AudioBufferLike = { copyToChannel(source: Float32Array, channel: number): void };
export type AudioSourceLike = {
  buffer: AudioBufferLike | null;
  onended: (() => void) | null;
  connect(destination: unknown): unknown;
  start(): void;
};
export type AudioContextLike = {
  readonly state: string;
  readonly destination: unknown;
  readonly outputLatency?: number;
  resume(): Promise<void>;
  close(): Promise<void>;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBufferLike;
  createBufferSource(): AudioSourceLike;
};

const MS_PER_SECOND = 1000;

// The platform's reported output latency in milliseconds, or null where it reports none.
function outputLatencyMs(context: AudioContextLike): number | null {
  const seconds = context.outputLatency;
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? seconds * MS_PER_SECOND : null;
}

// Plays 24 kHz s16le mono PCM from memory. `now` is the bench clock, read right after the source starts.
export function createContextPlayer(context: AudioContextLike, now: () => number): PcmPlayer {
  return {
    async resume() {
      if (context.state === 'suspended') await context.resume();
    },
    async play(pcm: Uint8Array): Promise<Playback> {
      const samples = pcm16ToFloat32(pcm);
      const buffer = context.createBuffer(1, Math.max(1, samples.length), REPLY_SAMPLE_RATE);
      buffer.copyToChannel(samples, 0);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      const ended = new Promise<void>((resolve) => {
        source.onended = () => resolve();
      });
      source.start();
      return {
        startedAtMs: now(),
        outputLatencyMs: outputLatencyMs(context),
        durationMs: (samples.length / REPLY_SAMPLE_RATE) * MS_PER_SECOND,
        ended,
      };
    },
    close: () => context.close(),
  };
}
