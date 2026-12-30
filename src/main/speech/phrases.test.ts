import { describe, expect, it } from 'vitest';
import { SAMPLE_RATE } from './loudness';
import { PhraseSplitter } from './phrases';

function phrases(...parts: [number, number][]): number[] {
  const splitter = new PhraseSplitter();
  const lengths: number[] = [];
  for (const [seconds, level] of parts) {
    for (let piece = 0; piece < seconds * 10; piece += 1) {
      const phrase = splitter.push(new Float32Array(SAMPLE_RATE / 10).fill(level));
      if (phrase) lengths.push(phrase.length / SAMPLE_RATE);
    }
  }
  return [...lengths, splitter.rest().length / SAMPLE_RATE];
}

describe('PhraseSplitter', () => {
  it('cuts at a pause and loses no sound', () => {
    const lengths = phrases([1, 0.2], [1, 0], [1, 0.2]);
    expect(lengths).toHaveLength(2);
    expect(lengths[0]).toBeCloseTo(1.6);
    expect(lengths.reduce((sum, length) => sum + length)).toBeCloseTo(3);
  });

  it('does not cut at a short stop, at silence alone or in steady noise', () => {
    expect(phrases([1, 0.2], [0.4, 0], [1, 0.2])).toHaveLength(1);
    expect(phrases([3, 0])).toHaveLength(1);
    expect(phrases([3, 0.01])).toHaveLength(1);
  });
});
