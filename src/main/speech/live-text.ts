import type { SpokenLanguage } from '../../shared/dictation';
import type { LivePass, SpeechEngine } from './engine';
import { concat, SAMPLE_RATE } from './loudness';
import { PhraseSplitter } from './phrases';
import { TERMS } from './recording';

/** Shows words while the user speaks (D-176). The final text is recognized apart from it. */
export interface LiveText {
  /** Everything heard so far. */
  push(samples: Float32Array): string;
}

export class FixedLiveText implements LiveText {
  private readonly pass: LivePass;

  constructor(engine: SpeechEngine, language: SpokenLanguage) {
    this.pass = engine.startLive(language, TERMS);
  }

  push(samples: Float32Array): string {
    return this.pass.push(samples);
  }
}

/** Seconds of speech after which the language of a phrase is judged, and judged again. */
const CHECKS = [1, 2.5];
/** From here on "Ukrainian" is not a short Russian phrase (docs/research/tinyasr.md). */
const ENOUGH_SPEECH = 2;
/** A pause before a phrase can be long; this much of its sound is enough to start from. */
const MAX_KEPT = 10 * SAMPLE_RATE;

/** Each phrase in its own language, like `MixedRecording`, but without waiting for its end. */
export class MixedLiveText implements LiveText {
  private readonly splitter = new PhraseSplitter();
  private readonly done: string[] = [];
  private current: { language: SpokenLanguage; pass: LivePass; text: string } | null = null;
  /** The phrase from its beginning, while its language may still change. */
  private kept: Float32Array[] = [];
  private checks = 0;

  constructor(
    private readonly engine: SpeechEngine,
    /** Russian or Ukrainian, whichever was heard last. */
    private slavic: SpokenLanguage | null,
  ) {}

  push(samples: Float32Array): string {
    const deciding = this.checks < CHECKS.length;
    if (deciding) this.keep(samples);
    const ended = this.splitter.push(samples) !== null;
    const due = this.splitter.spoken >= (CHECKS[this.checks] ?? Infinity);

    // A phrase shorter than the first check is judged when it ends.
    const switched = deciding && (due || (ended && !this.current)) && this.judge();
    if (due) this.checks += 1;
    if (this.current && !switched) this.current.text = this.current.pass.push(samples);
    if (this.checks >= CHECKS.length) this.kept = [];
    if (ended) this.endPhrase();
    return [...this.done, this.current?.text ?? ''].filter(Boolean).join(' ');
  }

  private keep(samples: Float32Array): void {
    this.kept.push(samples);
    let length = this.kept.reduce((sum, piece) => sum + piece.length, 0);
    while (length > MAX_KEPT) length -= this.kept.shift()?.length ?? length;
  }

  /** Starts the phrase over when its language turns out to be another one. */
  private judge(): boolean {
    const phrase = concat(this.kept);
    const heard = this.engine.detect(phrase);
    if (!heard) return false;
    const certain = heard.language !== 'uk' || heard.speech >= ENOUGH_SPEECH;
    if (certain && heard.language !== 'en') this.slavic = heard.language;
    const language = certain ? heard.language : (this.slavic ?? heard.language);
    if (this.current?.language === language) return false;
    this.current?.pass.free();
    const pass = this.engine.startLive(language, TERMS);
    this.current = { language, pass, text: pass.push(phrase) };
    return true;
  }

  private endPhrase(): void {
    if (this.current) {
      this.done.push(this.current.text);
      this.current.pass.free();
    }
    this.current = null;
    this.kept = [];
    this.checks = 0;
  }
}
