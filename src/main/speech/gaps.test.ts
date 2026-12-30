import { describe, expect, it } from 'vitest';
import type { Word } from './engine';
import { speechWithoutWords } from './gaps';
import { SAMPLE_RATE } from './loudness';

/** Pairs of seconds and loudness. */
function sound(...parts: [number, number][]): Float32Array {
  return Float32Array.from(
    parts.flatMap(([seconds, level]) =>
      Array.from({ length: seconds * SAMPLE_RATE }, (_, index) => (index % 2 ? level : -level)),
    ),
  );
}

const word = (start: number, end: number): Word => ({ text: 'word', start, end });

describe('speechWithoutWords', () => {
  it('finds nothing when every sound has its word', () => {
    const samples = sound([1, 0], [1, 0.2], [1, 0], [1, 0.2]);
    expect(speechWithoutWords(samples, [word(1, 2), word(3, 4)])).toEqual([]);
  });

  it('finds speech lost at the start, between words and at the end', () => {
    const samples = sound([1, 0.2], [1, 0], [1, 0.2], [1, 0], [1, 0.2], [1, 0], [1, 0.2]);
    const lost = speechWithoutWords(samples, [word(2, 3)]);
    expect(lost).toHaveLength(2);
    expect(lost[0]?.start).toBe(0);
    expect(lost[1]?.end).toBe(samples.length);

    const middle = speechWithoutWords(samples, [word(0, 1), word(2, 3), word(6, 7)]);
    expect(middle.map(({ start, end }) => [start / SAMPLE_RATE, end / SAMPLE_RATE])).toEqual([
      [3.25, 5.75],
    ]);
  });

  it('ignores quiet noise and short clicks in a pause', () => {
    const samples = sound([1, 0.2], [1, 0.005], [0.1, 0.2], [1, 0.005], [1, 0.2]);
    expect(speechWithoutWords(samples, [word(0, 1), word(3.1, 4.1)])).toEqual([]);
  });

  it('ignores a silent recording', () => {
    expect(speechWithoutWords(sound([3, 0.0005]), [])).toEqual([]);
  });
});
