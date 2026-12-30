import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import type { EngineFiles } from './engine';

const unzip = promisify(gunzip);

/** `folder` is resources/speech; its README says where the files come from. */
export async function readEngineFiles(
  folder: string,
  { detector }: { detector: boolean },
): Promise<EngineFiles> {
  const zipped = async (name: string) => unzip(await readFile(path.join(folder, name)));
  const [wasm, model, vad, languages] = await Promise.all([
    readFile(path.join(folder, 'tinyasr-relaxed.wasm')),
    zipped('en-ru-uk.tzf.gz'),
    zipped('silero_vad.onnx.gz'),
    detector ? zipped('tinylid.bin.gz') : null,
  ]);
  return { wasm: new Uint8Array(wasm), model, vad, ...(languages ? { detector: languages } : {}) };
}
