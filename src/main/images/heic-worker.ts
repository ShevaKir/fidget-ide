// Decodes one HEIC/HEIF picture off the main thread (D-166). The WebAssembly heap of
// libheif grows to ~200 MB on a phone photo and never shrinks, so it lives only as long
// as this worker.
import { createRequire } from 'node:module';
import { parentPort, workerData } from 'node:worker_threads';

interface HeifImage {
  get_width(): number;
  get_height(): number;
  display(
    target: { data: Uint8ClampedArray; width: number; height: number },
    done: (result: { data: Uint8ClampedArray } | null) => void,
  ): void;
  free(): void;
}

interface Libheif {
  ready: Promise<unknown>;
  HeifDecoder: new () => { decode(buffer: Uint8Array): HeifImage[]; decoder: { delete(): void } };
}

export interface HeicWorkerInput {
  bytes: Uint8Array;
  wasm: Uint8Array;
}

export interface DecodedBitmap {
  width: number;
  height: number;
  /** RGBA, rotation and mirroring from the file already applied. */
  rgba: Uint8ClampedArray;
}

const load = createRequire(import.meta.url);

async function decode({ bytes, wasm }: HeicWorkerInput): Promise<DecodedBitmap> {
  const factory = load('libheif-js/libheif-wasm/libheif.js') as (options: {
    wasmBinary: Uint8Array;
  }) => Libheif;
  const libheif = factory({ wasmBinary: wasm });
  await libheif.ready;
  const decoder = new libheif.HeifDecoder();
  const images = decoder.decode(bytes);
  try {
    const image = images[0];
    if (!image) throw new Error('No picture in the HEIF file');
    const width = image.get_width();
    const height = image.get_height();
    const rgba = await new Promise<Uint8ClampedArray>((resolve, reject) => {
      image.display({ data: new Uint8ClampedArray(width * height * 4), width, height }, (result) =>
        result ? resolve(result.data) : reject(new Error('Could not decode the HEIF picture')),
      );
    });
    return { width, height, rgba };
  } finally {
    for (const image of images) image.free();
    decoder.decoder.delete();
  }
}

decode(workerData as HeicWorkerInput).then(
  (bitmap) => parentPort?.postMessage({ bitmap }, [bitmap.rgba.buffer as ArrayBuffer]),
  (error: unknown) =>
    parentPort?.postMessage({ error: error instanceof Error ? error.message : String(error) }),
);
