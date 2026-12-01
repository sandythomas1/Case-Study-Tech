import { base64ByteLength, decodeBase64, isBase64, pcm16ToFloat32 } from '../../src/bench/pcm';

const encode = (bytes: number[]) => Buffer.from(bytes).toString('base64');

describe('base64 checks', () => {
  it.each([
    ['', false],
    ['AAAA', true],
    ['AAA=', true],
    ['AA==', true],
    ['AAA', false],
    ['A===', false],
    ['AA=A', false],
    ['AA AA', false],
    ['AA-_', false],
  ])('treats %p as base64: %p', (text, valid) => {
    expect(isBase64(text)).toBe(valid);
  });

  it.each([[[]], [[1]], [[1, 2]], [[1, 2, 3]], [[1, 2, 3, 4, 5]]])('counts the decoded bytes of %p', (bytes) => {
    const text = encode(bytes);
    if (text === '') return;
    expect(base64ByteLength(text)).toBe(bytes.length);
  });

  it('decodes to the original bytes', () => {
    expect(Array.from(decodeBase64(encode([0, 255, 16, 128])))).toEqual([0, 255, 16, 128]);
  });
});

describe('16-bit PCM to float samples', () => {
  it('reads little-endian signed samples and scales them to [-1, 1)', () => {
    const bytes = new Uint8Array([0x00, 0x00, 0xff, 0x7f, 0x00, 0x80, 0xff, 0xff]);
    const samples = pcm16ToFloat32(bytes);
    expect(Array.from(samples)).toEqual([0, 32767 / 32768, -1, -1 / 32768]);
  });

  it('gives no samples for no bytes', () => {
    expect(pcm16ToFloat32(new Uint8Array(0))).toHaveLength(0);
  });

  it('refuses a partial sample', () => {
    expect(() => pcm16ToFloat32(new Uint8Array(3))).toThrow(RangeError);
  });

  it('reads a view into a larger buffer from its own offset', () => {
    const backing = new Uint8Array([9, 9, 0xff, 0x7f, 9]);
    expect(Array.from(pcm16ToFloat32(backing.subarray(2, 4)))).toEqual([32767 / 32768]);
  });
});
