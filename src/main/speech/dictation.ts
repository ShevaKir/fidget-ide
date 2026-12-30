// Dictation into the prompt (D-174): the renderer records, a worker here recognizes.
// Nothing leaves the computer and nothing is written to disk.
import { app, systemPreferences, type WebContents } from 'electron';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { IpcChannel } from '../../shared/ipc';
import type { DictationLanguage, DictationStart, SpokenLanguage } from '../../shared/dictation';
import type { SpeechWorkerInput, SpeechWorkerMessage, SpeechWorkerResult } from './speech-worker';
import speechWorkerPath from './speech-worker?modulePath';

interface Dictation {
  worker: Worker;
  result: Promise<string>;
}

/** By window: each records on its own. */
const active = new Map<number, Dictation>();
/** A lone short phrase is most likely in the language of the dictation before it. */
let previous: SpokenLanguage | null = null;
/** Windows whose closing already stops their dictation. */
const watched = new WeakSet<WebContents>();

function modelFolder(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'speech')
    : path.join(app.getAppPath(), 'resources', 'speech');
}

function send(worker: Worker, message: SpeechWorkerMessage): void {
  worker.postMessage(message);
}

export async function startDictation(
  sender: WebContents,
  language: DictationLanguage,
): Promise<DictationStart> {
  // Only macOS has a question of its own; it remembers the answer.
  if (process.platform === 'darwin' && !(await systemPreferences.askForMediaAccess('microphone'))) {
    return 'denied';
  }
  cancelDictation(sender);
  if (sender.isDestroyed()) return 'denied';

  const input: SpeechWorkerInput = { folder: modelFolder(), language, previous };
  const worker = new Worker(speechWorkerPath, { workerData: input });
  const { id } = sender;
  const result = new Promise<string>((resolve, reject) => {
    worker.on('message', (message: SpeechWorkerResult) => {
      if ('live' in message) {
        // Words of a dictation that was dropped meanwhile must not reach the next one.
        if (active.get(id)?.worker === worker && !sender.isDestroyed()) {
          sender.send(IpcChannel.DictationText, message.live);
        }
        return;
      }
      if ('error' in message) {
        reject(new Error(message.error));
        return;
      }
      // English says nothing about the choice between Russian and Ukrainian.
      if (message.heard && message.heard !== 'en') previous = message.heard;
      resolve(message.text);
    });
    worker.once('error', reject);
    worker.once('exit', () => reject(new Error('The dictation was cancelled')));
  });
  // A failure before the user stops is reported when the renderer asks for the text.
  result.catch(() => undefined);
  active.set(id, { worker, result });
  if (!watched.has(sender)) {
    watched.add(sender);
    sender.once('destroyed', () => stopWorker(id));
  }
  return 'started';
}

export function addDictationAudio(sender: WebContents, samples: Float32Array): void {
  const dictation = active.get(sender.id);
  if (dictation) send(dictation.worker, samples);
}

export async function finishDictation(sender: WebContents): Promise<string> {
  const dictation = active.get(sender.id);
  if (!dictation) throw new Error('No dictation to finish');
  send(dictation.worker, null);
  try {
    return await dictation.result;
  } finally {
    if (active.get(sender.id) === dictation) stopWorker(sender.id);
  }
}

export function cancelDictation(sender: WebContents): void {
  stopWorker(sender.id);
}

function stopWorker(id: number): void {
  const dictation = active.get(id);
  if (!dictation) return;
  active.delete(id);
  void dictation.worker.terminate();
}
