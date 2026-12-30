// The recognizer sometimes drops words after a pause or at the start and the end of a
// recording (tinyasr issues 91 and 107). A lost "don't commit" is worse than a typo, so
// stretches that sound like speech but got no words are found here and recognized again.
import type { Word } from './engine';
import {
  FRAMES_PER_SECOND,
  loudness,
  MIN_SPEECH_FRAMES,
  SAMPLE_RATE,
  speechThreshold,
} from './loudness';

/** Word times are rough: the sound this near to a word belongs to it. */
const WORD_MARGIN = 0.25;
/** A gap this short cannot hold a lost word. */
const MIN_GAP = 0.3;

/** In samples. */
export interface Span {
  start: number;
  end: number;
}

/** Stretches between the words that sound like speech, from word to word. */
export function speechWithoutWords(samples: Float32Array, words: Word[]): Span[] {
  const frames = loudness(samples);
  const threshold = speechThreshold(frames);
  const length = samples.length / SAMPLE_RATE;

  const spans: Span[] = [];
  let from = 0;
  for (const next of [...words, null]) {
    const start = from === 0 ? 0 : from + WORD_MARGIN;
    const end = next ? next.start - WORD_MARGIN : length;
    if (end - start >= MIN_GAP) {
      const inside = frames.slice(
        Math.ceil(start * FRAMES_PER_SECOND),
        Math.floor(end * FRAMES_PER_SECOND),
      );
      if (inside.filter((value) => value > threshold).length >= MIN_SPEECH_FRAMES) {
        spans.push({
          start: Math.round(start * SAMPLE_RATE),
          end: Math.min(samples.length, Math.round(end * SAMPLE_RATE)),
        });
      }
    }
    if (next) from = Math.max(from, next.end);
  }
  return spans;
}
