// The real models on a real voice, as in recording.test.ts.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { beforeAll, expect, it } from 'vitest';
import { SpeechEngine } from './engine';
import { readEngineFiles } from './files';
import { FixedLiveText, MixedLiveText, type LiveText } from './live-text';
import { SAMPLE_RATE } from './loudness';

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

function versions(live: LiveText, samples: Float32Array): string[] {
  const texts: string[] = [];
  for (let from = 0; from < samples.length; from += PIECE) {
    texts.push(live.push(samples.slice(from, from + PIECE)));
  }
  return texts;
}

const lives: [string, () => LiveText][] = [
  ['a chosen language', () => new FixedLiveText(engine, 'en')],
  ['Auto', () => new MixedLiveText(engine, 'ru')],
];

it.each(lives)('shows words long before the end with %s', (_name, create) => {
  const texts = versions(create(), speech);
  expect(texts[30]).toMatch(/fellow/i);
  expect(texts.at(-1)).toMatch(/fellow Americans.*ask not.*your country/i);
});

it.each(lives)('shows nothing for silence with %s', (_name, create) => {
  expect(versions(create(), new Float32Array(SAMPLE_RATE * 2)).join('')).toBe('');
});
