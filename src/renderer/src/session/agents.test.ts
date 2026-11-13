import { describe, expect, it } from 'vitest';
import { shortDescription } from './agents';

describe('shortDescription', () => {
  it('keeps the first sentence', () => {
    expect(shortDescription('Counts files. Use when asked.')).toBe('Counts files.');
    expect(shortDescription('No period here')).toBe('No period here');
    expect(shortDescription(undefined)).toBeUndefined();
  });

  it('cuts a long sentence', () => {
    const text = `${'word '.repeat(40)}end.`;
    const short = shortDescription(text) ?? '';
    expect(short.length).toBeLessThanOrEqual(90);
    expect(short.endsWith('…')).toBe(true);
  });
});
