import { z } from 'zod';

/** What the bundled speech model understands (D-174); not the languages of the interface. */
export const spokenLanguages = ['uk', 'en', 'ru'] as const;
export type SpokenLanguage = (typeof spokenLanguages)[number];

/** `auto` finds the language of every phrase (D-175). */
export const dictationLanguages = ['auto', ...spokenLanguages] as const;
export type DictationLanguage = (typeof dictationLanguages)[number];
export const dictationLanguageSchema = z.enum(dictationLanguages);

/** The recognizer takes mono audio at this rate. */
export const DICTATION_SAMPLE_RATE = 16_000;
/** One message with sound from the renderer; far above what the recorder sends. */
export const MAX_DICTATION_CHUNK = DICTATION_SAMPLE_RATE * 2;
/** A forgotten microphone stops by itself. */
export const MAX_DICTATION_SECONDS = 10 * 60;

export type DictationStart = 'started' | 'denied';
