// Pure audio helpers for the live voice adapter (Issue 219). Everything stays in memory: nothing here
// touches storage, files or the network, and nothing is printed.

// What the session service hears: 16 kHz, 16-bit little-endian, mono (speech/interface.py).
export const CAPTURE_SAMPLE_RATE = 16_000;
// What it sends back: 24 kHz, 16-bit little-endian, mono.
export const REPLY_SAMPLE_RATE = 24_000;
// The server refuses more than 20 s of audio, so a turn is sent before that.
export const MAX_TURN_MS = 18_000;

// `input` at `fromRate`, averaged down to `toRate`. A rate at or below `toRate` is copied as is.
export function downsample(input: Float32Array, fromRate: number, toRate: number = CAPTURE_SAMPLE_RATE): Float32Array {
  if (fromRate <= toRate) return input.slice();
  const ratio = fromRate / toRate;
  const output = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < output.length; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j += 1) sum += input[j] ?? 0;
    output[i] = end > start ? sum / (end - start) : 0;
  }
  return output;
}

// Floats in [-1, 1] as signed 16-bit little-endian bytes, clipped.
export function floatToPcm16(samples: Float32Array): Uint8Array {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i += 1) {
    const clipped = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(i * 2, clipped < 0 ? clipped * 0x8000 : clipped * 0x7fff, true);
  }
  return bytes;
}

// Signed 16-bit little-endian samples as floats in [-1, 1), the form an AudioBuffer holds.
export function pcm16ToFloat32(bytes: Uint8Array): Float32Array {
  if (bytes.length % 2 !== 0) throw new RangeError('PCM audio must hold whole 16-bit samples.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const samples = new Float32Array(bytes.length / 2);
  for (let i = 0; i < samples.length; i += 1) samples[i] = view.getInt16(i * 2, true) / 32768;
  return samples;
}

const base64Pattern = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export const isBase64 = (text: string) => text !== '' && base64Pattern.test(text);

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) binary += String.fromCharCode(...bytes.subarray(i, i + step));
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function rms(frame: Float32Array): number {
  if (frame.length === 0) return 0;
  let sum = 0;
  for (const sample of frame) sum += sample * sample;
  return Math.sqrt(sum / frame.length);
}

export type TurnDetectorOptions = Readonly<{
  // Loudness that counts as speech, whatever the room's noise floor.
  minThreshold: number;
  // Speech must stay above the threshold this long before a turn starts.
  minSpeechMs: number;
  // Quiet this long after speech ends the turn.
  endSilenceMs: number;
  // Audio kept from just before speech starts, so the first word isn't clipped.
  prerollMs: number;
  maxTurnMs: number;
}>;

export const TURN_DETECTOR_DEFAULTS: TurnDetectorOptions = {
  minThreshold: 0.012,
  minSpeechMs: 250,
  endSilenceMs: 1_200,
  prerollMs: 300,
  maxTurnMs: MAX_TURN_MS,
};

export type TurnDetector = {
  // Adds one 16 kHz frame. `done` means the student has finished speaking.
  push(frame: Float32Array): 'waiting' | 'speaking' | 'done';
  // Everything heard for this turn, preroll included, as 16 kHz floats.
  audio(): Float32Array;
};

// Finds one spoken turn in a stream of 16 kHz frames by loudness: it waits for speech, then ends the
// turn after a stretch of quiet, or at the length limit. The threshold follows the room's noise floor.
export function createTurnDetector(options: TurnDetectorOptions = TURN_DETECTOR_DEFAULTS): TurnDetector {
  const msOf = (samples: number) => (samples / CAPTURE_SAMPLE_RATE) * 1000;
  let preroll: Float32Array[] = [];
  let prerollSamples = 0;
  let turn: Float32Array[] = [];
  let turnSamples = 0;
  let loudSamples = 0;
  let quietSamples = 0;
  let speaking = false;
  let noise = options.minThreshold / 3;

  return {
    push(frame) {
      const level = rms(frame);
      const threshold = Math.max(options.minThreshold, noise * 3);
      const loud = level >= threshold;
      if (!speaking) {
        if (!loud) noise = noise * 0.95 + level * 0.05;
        preroll.push(frame);
        prerollSamples += frame.length;
        while (preroll.length > 1 && msOf(prerollSamples - (preroll[0]?.length ?? 0)) >= options.prerollMs) {
          prerollSamples -= preroll.shift()?.length ?? 0;
        }
        loudSamples = loud ? loudSamples + frame.length : 0;
        if (msOf(loudSamples) < options.minSpeechMs) return 'waiting';
        speaking = true;
        turn = preroll;
        turnSamples = prerollSamples;
        preroll = [];
        prerollSamples = 0;
        quietSamples = 0;
        return 'speaking';
      }
      turn.push(frame);
      turnSamples += frame.length;
      quietSamples = loud ? 0 : quietSamples + frame.length;
      if (msOf(quietSamples) >= options.endSilenceMs || msOf(turnSamples) >= options.maxTurnMs) return 'done';
      return 'speaking';
    },
    audio() {
      const out = new Float32Array(turnSamples);
      let offset = 0;
      for (const frame of turn) {
        out.set(frame, offset);
        offset += frame.length;
      }
      return out;
    },
  };
}
