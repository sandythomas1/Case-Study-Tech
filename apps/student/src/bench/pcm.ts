// Audio helpers for the bench harness (#20). Everything stays in memory: nothing here touches
// storage, files or the network.

// The bench clips the server sends: 16 kHz, 16-bit, mono, so 32 000 bytes per second.
export const CLIP_BYTES_PER_SECOND = 32_000;
// The reply speech both providers return: 24 kHz, 16-bit little-endian, mono.
export const REPLY_SAMPLE_RATE = 24_000;

const base64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

// Standard, padded base64 with at least one byte.
export const isBase64 = (text: string) => text !== '' && base64.test(text);

// The number of bytes `text` decodes to. `text` must be valid base64.
export function base64ByteLength(text: string): number {
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  return (text.length / 4) * 3 - padding;
}

export function decodeBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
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
