import { describe, expect, it } from 'vitest';
import type { SpokenLanguage } from '../../shared/dictation';
import type { SpeechEngine, Word } from './engine';
import { SAMPLE_RATE } from './loudness';
import { MixedRecording } from './mixed-recording';

interface Phrase {
  heard: SpokenLanguage;
  seconds: number;
}

/**
 * Stands in for the models: phrases differ by loudness, 0.1 for the first, 0.11 for the
 * second and so on, and the text is `language:numbers` for each stretch of one language.
 */
function dictate(phrases: Phrase[], previous: SpokenLanguage | null = null) {
  const numbersIn = (samples: Float32Array) => {
    const found = new Set<number>();
    for (const sample of samples) {
      if (sample > 0.05) found.add(Math.round((sample - 0.1) * 100));
    }
    return [...found];
  };
  const engine = {
    detect: (samples: Float32Array) => {
      const numbers = numbersIn(samples);
      const first = phrases[numbers[0] ?? -1];
      if (!first) return null;
      const speech = numbers.reduce((sum, number) => sum + (phrases[number]?.seconds ?? 0), 0);
      return { language: first.heard, speech };
    },
    start: (language: string) => {
      const numbers: number[] = [];
      let seconds = 0;
      return {
        push: (samples: Float32Array) => {
          numbers.push(...numbersIn(samples));
          seconds += samples.length / SAMPLE_RATE;
          return [];
        },
        finish: (): Word[] => [{ text: `${language}:${numbers.join('')}`, start: 0, end: seconds }],
      };
    },
  } as unknown as SpeechEngine;

  const recording = new MixedRecording(engine, previous);
  phrases.forEach(({ seconds }, index) => {
    recording.push(new Float32Array(seconds * SAMPLE_RATE).fill(0.1 + index / 100));
    recording.push(new Float32Array(SAMPLE_RATE));
  });
  return { text: recording.finish(), language: recording.language };
}

const long = (heard: SpokenLanguage): Phrase => ({ heard, seconds: 2 });
const short = (heard: SpokenLanguage): Phrase => ({ heard, seconds: 1 });

describe('MixedRecording', () => {
  it('recognizes each phrase in its language, neighbours together', () => {
    const result = dictate([long('ru'), long('ru'), long('uk'), short('en'), long('uk')]);
    expect(result).toEqual({ text: 'ru:01 uk:2 en:3 uk:4', language: 'uk' });
  });

  it('gives a short "Ukrainian" phrase the language of a certain one', () => {
    expect(dictate([long('ru'), short('uk')]).text).toBe('ru:01');
    expect(dictate([short('uk'), long('ru')]).text).toBe('ru:01');
    expect(dictate([long('uk'), short('uk')]).text).toBe('uk:01');
  });

  it('keeps the order when English comes before the language is known', () => {
    expect(dictate([short('uk'), short('en'), long('ru')]).text).toBe('ru:0 en:1 ru:2');
    expect(dictate([short('uk'), short('en')]).text).toBe('uk:0 en:1');
  });

  it('takes the language of the earlier dictation for a lone short phrase', () => {
    expect(dictate([short('uk')], 'ru').text).toBe('ru:0');
    expect(dictate([short('uk')]).text).toBe('uk:0');
    // Two short ones make up enough speech to be sure.
    expect(dictate([short('uk'), short('uk')], 'ru').text).toBe('uk:01');
  });
});
