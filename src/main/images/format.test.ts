import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fitSize, MAX_EDGE, rgbaToBgra, sniffImage } from './format';

const bytes = (...parts: (string | number[])[]): Uint8Array =>
  new Uint8Array(
    parts.flatMap((part) =>
      typeof part === 'string' ? [...part].map((c) => c.charCodeAt(0)) : part,
    ),
  );

describe('sniffImage', () => {
  it('tells formats apart by their first bytes', () => {
    expect(sniffImage(bytes([0x89], 'PNG\r\n\x1a\n', [0, 0, 0, 0]))).toBe('png');
    expect(sniffImage(bytes([0xff, 0xd8, 0xff, 0xe0], [0, 0, 0, 0, 0, 0, 0, 0]))).toBe('jpeg');
    expect(sniffImage(bytes('GIF89a', [0, 0, 0, 0, 0, 0]))).toBe('gif');
    expect(sniffImage(bytes('RIFF', [0, 0, 0, 0], 'WEBP'))).toBe('webp');
  });

  it('recognizes HEIC from an iPhone and other HEIF brands, not AVIF', () => {
    const heic = readFileSync(
      new URL('../../../tests/fixtures/images/gradient.heic', import.meta.url),
    );
    expect(sniffImage(new Uint8Array(heic))).toBe('heif');
    expect(sniffImage(bytes([0, 0, 0, 24], 'ftypmif1'))).toBe('heif');
    expect(sniffImage(bytes([0, 0, 0, 24], 'ftypavif'))).toBe(null);
  });

  it('knows nothing of other or too short files', () => {
    expect(sniffImage(bytes('%PDF-1.7\n', [0, 0, 0]))).toBe(null);
    expect(sniffImage(bytes([0xff, 0xd8, 0xff]))).toBe(null);
  });
});

describe('fitSize', () => {
  it('shrinks the long edge to the limit and keeps the proportions', () => {
    expect(fitSize(4032, 3024)).toEqual({ width: MAX_EDGE, height: 1176 });
    expect(fitSize(3024, 4032)).toEqual({ width: 1176, height: MAX_EDGE });
  });

  it('does not enlarge a small picture', () => {
    expect(fitSize(64, 48)).toEqual({ width: 64, height: 48 });
  });
});

describe('rgbaToBgra', () => {
  it('swaps red and blue of every pixel', () => {
    expect([...rgbaToBgra(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))]).toEqual([
      3, 2, 1, 4, 7, 6, 5, 8,
    ]);
  });
});
