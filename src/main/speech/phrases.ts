import {
  concat,
  FRAME,
  FRAMES_PER_SECOND,
  loudness,
  MIN_SPEECH_FRAMES,
  speechThreshold,
} from './loudness';

/** People change the language at a pause, not at the short stops inside a phrase. */
const PAUSE_FRAMES = 0.6 * FRAMES_PER_SECOND;
/** The room and the voice are judged by the last half a minute. */
const REMEMBERED_FRAMES = 30 * FRAMES_PER_SECOND;

/** Cuts sound that is still being recorded into phrases; joined, they give all of it back. */
export class PhraseSplitter {
  private chunks: Float32Array[] = [];
  /** Sound that does not fill a frame yet. */
  private tail = new Float32Array(0);
  private recent: number[] = [];
  private speech = 0;
  private quiet = 0;

  /** A phrase when this piece of sound completes one. */
  push(samples: Float32Array): Float32Array | null {
    this.chunks.push(samples);
    const pending = concat([this.tail, samples]);
    const frames = loudness(pending);
    this.tail = pending.slice(frames.length * FRAME);
    this.recent = [...this.recent, ...frames].slice(-REMEMBERED_FRAMES);
    const threshold = speechThreshold(this.recent);
    for (const frame of frames) {
      if (frame > threshold) {
        this.speech += 1;
        this.quiet = 0;
      } else {
        this.quiet += 1;
      }
    }
    return this.speech >= MIN_SPEECH_FRAMES && this.quiet >= PAUSE_FRAMES ? this.rest() : null;
  }

  /** Seconds of speech since the last phrase. */
  get spoken(): number {
    return this.speech / FRAMES_PER_SECOND;
  }

  /** Everything since the last phrase. */
  rest(): Float32Array {
    const phrase = concat(this.chunks);
    this.chunks = [];
    this.speech = 0;
    this.quiet = 0;
    return phrase;
  }
}
