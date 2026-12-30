// Recognizes one dictation off the main thread (D-174). The worker lives as long as the
// dictation, so the ~100 MB of the model are taken only while the user speaks.
import { parentPort, workerData } from 'node:worker_threads';
import type { DictationLanguage, SpokenLanguage } from '../../shared/dictation';
import { SpeechEngine } from './engine';
import { readEngineFiles } from './files';
import { FixedLiveText, MixedLiveText, type LiveText } from './live-text';
import { SAMPLE_RATE } from './loudness';
import { MixedRecording } from './mixed-recording';
import { Recording } from './recording';

export interface SpeechWorkerInput {
  folder: string;
  language: DictationLanguage;
  /** What `auto` heard in the dictation before this one. */
  previous: SpokenLanguage | null;
}

/** Sound, or `null` when the user stopped. */
export type SpeechWorkerMessage = Float32Array | null;
export type SpeechWorkerResult =
  /** What is heard so far; the final text replaces it. */
  { live: string } | { text: string; heard: SpokenLanguage | null } | { error: string };

/** A computer that falls this far behind the voice gets no live text, only the final one. */
const MAX_LAG_SECONDS = 3;

const { folder, language, previous } = workerData as SpeechWorkerInput;

function answer(result: SpeechWorkerResult): void {
  parentPort?.postMessage(result);
}

function fail(error: unknown): void {
  answer({ error: error instanceof Error ? error.message : String(error) });
}

async function run(): Promise<void> {
  const engine = await SpeechEngine.load(
    await readEngineFiles(folder, { detector: language === 'auto' }),
  );
  const recording =
    language === 'auto' ? new MixedRecording(engine, previous) : new Recording(engine, language);
  let live: LiveText | null =
    language === 'auto' ? new MixedLiveText(engine, previous) : new FixedLiveText(engine, language);
  let shown = '';
  let started: number | null = null;
  let heard = 0;

  const showLive = (samples: Float32Array) => {
    if (!live) return;
    started ??= performance.now();
    heard += samples.length / SAMPLE_RATE;
    try {
      const text = live.push(samples);
      if (text && text !== shown) answer({ live: text });
      shown = text;
      if ((performance.now() - started) / 1000 - heard > MAX_LAG_SECONDS) live = null;
    } catch {
      // Only a preview: the recording goes on without it.
      live = null;
    }
  };

  // Sound that came while the model was loading waits in the port until now.
  parentPort?.on('message', (message: SpeechWorkerMessage) => {
    try {
      if (message) {
        recording.push(message);
        showLive(message);
      } else answer({ text: recording.finish(), heard: recording.language });
    } catch (error) {
      fail(error);
    }
  });
}

run().catch(fail);
