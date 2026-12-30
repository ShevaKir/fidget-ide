import type { SpokenLanguage } from '../../shared/dictation';
import type { Pass, SpeechEngine, Word } from './engine';
import { speechWithoutWords } from './gaps';
import { concat, SAMPLE_RATE } from './loudness';

const BEAM = 4;
const GREEDY = 1;
/** Without a quiet moment before the speech the recognizer may miss the first word. */
const LEAD_IN = SAMPLE_RATE * 0.3;
/**
 * Words to write in Latin script when they are heard inside Russian or Ukrainian speech.
 * Short on purpose: with a few hundred terms the hint stops working (D-174).
 */
export const TERMS =
  'commit, push, main, build, pull request, backend, frontend, API, JSON, TypeScript, typecheck, Electron, renderer, preload, useEffect';

function withSilence(samples: Float32Array): Float32Array {
  const padded = new Float32Array(samples.length + 2 * LEAD_IN);
  padded.set(samples, LEAD_IN);
  return padded;
}

/** Speech in one language: recognized while the user speaks, so little is left to do at the end. */
export class Recording {
  private readonly chunks: Float32Array[] = [];
  private readonly words: Word[] = [];
  private readonly pass: Pass;

  constructor(
    private readonly engine: SpeechEngine,
    readonly language: SpokenLanguage,
  ) {
    this.pass = engine.start(language, BEAM, TERMS);
    this.push(new Float32Array(LEAD_IN));
  }

  push(samples: Float32Array): void {
    this.chunks.push(samples);
    this.words.push(...this.pass.push(samples));
  }

  finish(): string {
    this.words.push(...this.pass.finish());
    const samples = concat(this.chunks);
    const lost = speechWithoutWords(samples, this.words).flatMap(({ start, end }) =>
      this.recognize(samples.subarray(start, end)).map((word) => ({
        ...word,
        // Only the order matters from here on.
        start: start / SAMPLE_RATE + word.start,
      })),
    );
    return (
      [...this.words, ...lost]
        .sort((a, b) => a.start - b.start)
        .map((word) => word.text)
        .join(' ')
        .trim()
        // The recognizer's mark for a thought cut off, which here only means Stop was pressed.
        .replace(/\.\.\.$/, '.')
    );
  }

  /** The two searches lose different words, so the second is tried when the first is silent. */
  private recognize(samples: Float32Array): Word[] {
    for (const beam of [BEAM, GREEDY]) {
      const pass = this.engine.start(this.language, beam, TERMS);
      const words = [...pass.push(withSilence(samples)), ...pass.finish()];
      if (words.length > 0) return words;
    }
    return [];
  }
}
