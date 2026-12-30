// Recognizes one dictation off the main thread (D-174). The worker lives as long as the
// dictation, so the ~100 MB of the model are taken only while the user speaks.
import { parentPort, workerData } from 'node:worker_threads';
import type { DictationLanguage, SpokenLanguage } from '../../shared/dictation';
import { SpeechEngine } from './engine';
import { readEngineFiles } from './files';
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
export type SpeechWorkerResult = { text: string; heard: SpokenLanguage | null } | { error: string };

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
  // Sound that came while the model was loading waits in the port until now.
  parentPort?.on('message', (message: SpeechWorkerMessage) => {
    try {
      if (message) recording.push(message);
      else answer({ text: recording.finish(), heard: recording.language });
    } catch (error) {
      fail(error);
    }
  });
}

run().catch(fail);
