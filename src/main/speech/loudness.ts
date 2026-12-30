import { DICTATION_SAMPLE_RATE } from '../../shared/dictation';

export const SAMPLE_RATE = DICTATION_SAMPLE_RATE;
export const FRAME = SAMPLE_RATE / 50;
export const FRAMES_PER_SECOND = SAMPLE_RATE / FRAME;
/** A shorter burst is a click or the edge of a word that has its text. */
export const MIN_SPEECH_FRAMES = 10;

/** Speech is louder than this share of the recording's loud frames. */
const LOUD_SHARE = 0.1;
/** Quieter than this is never speech, however silent the recording is. */
const FLOOR = 0.002;

/** Loudness of every whole frame. */
export function loudness(samples: Float32Array): number[] {
  const frames: number[] = [];
  for (let from = 0; from + FRAME <= samples.length; from += FRAME) {
    let sum = 0;
    for (let index = from; index < from + FRAME; index += 1) sum += (samples[index] ?? 0) ** 2;
    frames.push(Math.sqrt(sum / FRAME));
  }
  return frames;
}

/** What counts as speech among these frames. */
export function speechThreshold(frames: number[]): number {
  // Not the maximum: one knock on the desk would hide all the speech.
  const loud = [...frames].sort((a, b) => a - b)[Math.floor(frames.length * 0.95)] ?? 0;
  return Math.max(FLOOR, loud * LOUD_SHARE);
}

export function concat(chunks: Float32Array[]): Float32Array {
  const all = new Float32Array(chunks.reduce((length, chunk) => length + chunk.length, 0));
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.length;
  }
  return all;
}
