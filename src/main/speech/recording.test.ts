// The real model on a real voice: President Kennedy's 1961 address, public domain.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { SpeechEngine } from './engine';
import { readEngineFiles } from './files';
import { SAMPLE_RATE } from './loudness';
import { MixedRecording } from './mixed-recording';
import { Recording } from './recording';

const root = path.resolve(import.meta.dirname, '../../..');
const PIECE = 1600;

let engine: SpeechEngine;
let speech: Float32Array;

beforeAll(async () => {
  engine = await SpeechEngine.load(
    await readEngineFiles(path.join(root, 'resources/speech'), { detector: true }),
  );
  const wav = await readFile(path.join(root, 'tests/fixtures/speech/jfk.wav'));
  const data = wav.subarray(wav.indexOf('data') + 8);
  speech = Float32Array.from(
    { length: Math.floor(data.length / 2) },
    (_, index) => data.readInt16LE(index * 2) / 32768,
  );
});

function dictate(samples: Float32Array): string {
  const recording = new Recording(engine, 'en');
  for (let from = 0; from < samples.length; from += PIECE) {
    recording.push(samples.slice(from, from + PIECE));
  }
  return recording.finish();
}

describe('MixedRecording', () => {
  it('finds the language by itself and keeps the sentences whole', () => {
    const recording = new MixedRecording(engine, null);
    for (let from = 0; from < speech.length; from += PIECE) {
      recording.push(speech.slice(from, from + PIECE));
    }
    const words = (text: string) => text.toLowerCase().match(/\p{L}+/gu);
    expect(words(recording.finish())).toEqual(words(dictate(speech)));
  });

  it('gives no text for silence', () => {
    const recording = new MixedRecording(engine, null);
    recording.push(new Float32Array(SAMPLE_RATE * 2));
    expect(recording.finish()).toBe('');
  });
});

describe('Recording', () => {
  it('turns speech that comes in pieces into text', () => {
    expect(dictate(speech)).toMatch(
      /fellow Americans.* ask not.* what your country can do for you.* ask what you can do for your country/i,
    );
  });

  it('keeps the first word of a recording that starts with speech', () => {
    // "Ask not" begins about 3.3 s in.
    expect(dictate(speech.slice(Math.round(3.25 * SAMPLE_RATE)))).toMatch(/^ask not/i);
  });

  it('gives no text for silence', () => {
    expect(dictate(new Float32Array(SAMPLE_RATE * 2))).toBe('');
  });

  it('refuses a language the model does not have', () => {
    expect(() => engine.start('de', 1, '')).toThrow(/Speech recognition/);
  });
});
