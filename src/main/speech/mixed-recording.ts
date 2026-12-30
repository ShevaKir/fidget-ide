import type { SpokenLanguage } from '../../shared/dictation';
import type { SpeechEngine } from './engine';
import { concat } from './loudness';
import { PhraseSplitter } from './phrases';
import { Recording } from './recording';

/**
 * From this much speech on the detected language is right. Shorter Russian phrases are
 * often taken for Ukrainian, and with confidence (docs/research/tinyasr.md); the other
 * mistakes were not seen. The detector counts up to 0.4 s of the pauses around as speech.
 */
const ENOUGH_SPEECH = 2;

/**
 * A dictation that changes the language between phrases (D-175). The recognizer takes one
 * language at a time, so each phrase gets its own; neighbours in the same language are
 * recognized together, which keeps a sentence whole over a pause.
 */
export class MixedRecording {
  private readonly splitter = new PhraseSplitter();
  private readonly texts: string[] = [];
  private current: { language: SpokenLanguage; recording: Recording } | null = null;
  /** From the first phrase of an unknown language on; kept in order until it is known. */
  private waiting: { phrase: Float32Array; language: SpokenLanguage | null }[] = [];
  /** Russian or Ukrainian, whichever was certain last. */
  private slavic: SpokenLanguage | null = null;

  /** `previous` is the `language` of an earlier dictation: a lone short phrase needs it. */
  constructor(
    private readonly engine: SpeechEngine,
    private readonly previous: SpokenLanguage | null,
  ) {}

  /** What to pass to the next dictation as `previous`. */
  get language(): SpokenLanguage | null {
    return this.slavic ?? this.previous;
  }

  push(samples: Float32Array): void {
    const phrase = this.splitter.push(samples);
    if (phrase) this.add(phrase);
  }

  finish(): string {
    this.add(this.splitter.rest());
    const unknown = this.waiting.filter((item) => !item.language).map((item) => item.phrase);
    if (unknown.length > 0) {
      // Several short phrases together may be long enough.
      const heard = this.engine.detect(concat(unknown));
      const certain = heard && heard.speech >= ENOUGH_SPEECH;
      this.release(certain ? heard.language : heard && (this.previous ?? heard.language));
    }
    this.close();
    return this.texts.filter(Boolean).join(' ');
  }

  private add(phrase: Float32Array): void {
    const heard = this.engine.detect(phrase);
    if (!heard) {
      // A pause or a noise: it stays with the speech before it.
      const last = this.waiting.at(-1);
      if (last) last.phrase = concat([last.phrase, phrase]);
      else if (this.current) this.current.recording.push(phrase);
      else this.waiting.push({ phrase, language: null });
      return;
    }
    const certain = heard.language !== 'uk' || heard.speech >= ENOUGH_SPEECH;
    if (certain && heard.language !== 'en') this.slavic = heard.language;

    const language = certain ? heard.language : this.slavic;
    this.waiting.push({ phrase, language });
    // English does not tell whether a short phrase before it was Russian or Ukrainian.
    if (this.slavic || this.waiting.every((item) => item.language)) this.release(this.slavic);
  }

  /** Recognizes what waited; without `language` the unknown phrases held no speech. */
  private release(language: SpokenLanguage | null): void {
    for (const item of this.waiting) {
      const known = item.language ?? language;
      if (known) this.recognize(item.phrase, known);
    }
    this.waiting = [];
  }

  private recognize(samples: Float32Array, language: SpokenLanguage): void {
    if (this.current?.language !== language) {
      this.close();
      this.current = { language, recording: new Recording(this.engine, language) };
    }
    this.current.recording.push(samples);
  }

  private close(): void {
    if (this.current) this.texts.push(this.current.recording.finish());
    this.current = null;
  }
}
