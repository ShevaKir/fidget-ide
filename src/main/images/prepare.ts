// Turns a picture Claude does not take as is into one it does (D-166): HEIC/HEIF from
// phones, and PNG or JPEG over the 5 MB request limit. The rest is the renderer's job.
import { nativeImage, type NativeImage } from 'electron';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';
import type { ImageAttachment } from '../../shared/ipc';
import { MAX_IMAGE_BYTES } from '../../shared/ipc';
import { fitSize, rgbaToBgra, sniffImage } from './format';
import type { DecodedBitmap, HeicWorkerInput } from './heic-worker';
import heicWorkerPath from './heic-worker?modulePath';

const load = createRequire(import.meta.url);
const JPEG_QUALITY = 85;

async function decodeHeif(bytes: Uint8Array): Promise<NativeImage> {
  const wasm = await readFile(load.resolve('libheif-js/libheif-wasm/libheif.wasm'));
  const input: HeicWorkerInput = { bytes, wasm };
  const bitmap = await new Promise<DecodedBitmap>((resolve, reject) => {
    const worker = new Worker(heicWorkerPath, { workerData: input });
    worker.once('message', (message: { bitmap?: DecodedBitmap; error?: string }) => {
      void worker.terminate();
      if (message.bitmap) resolve(message.bitmap);
      else reject(new Error(message.error ?? 'Could not decode the HEIF picture'));
    });
    worker.once('error', reject);
  });
  const pixels = rgbaToBgra(new Uint8Array(bitmap.rgba.buffer));
  return nativeImage.createFromBitmap(Buffer.from(pixels.buffer), {
    width: bitmap.width,
    height: bitmap.height,
  });
}

function shrink(image: NativeImage): NativeImage {
  const size = image.getSize();
  const target = fitSize(size.width, size.height);
  return target.width === size.width ? image : image.resize({ ...target, quality: 'good' });
}

function attachment(mediaType: ImageAttachment['mediaType'], data: Buffer): ImageAttachment {
  if (data.length > MAX_IMAGE_BYTES) throw new Error('The picture is still too large');
  return { mediaType, data: data.toString('base64') };
}

export async function prepareImage(bytes: Uint8Array): Promise<ImageAttachment> {
  const format = sniffImage(bytes);
  if (format === 'heif') {
    return attachment('image/jpeg', shrink(await decodeHeif(bytes)).toJPEG(JPEG_QUALITY));
  }
  if (format === 'png' || format === 'jpeg') {
    const image = nativeImage.createFromBuffer(Buffer.from(bytes));
    if (image.isEmpty()) throw new Error('Could not decode the picture');
    const small = shrink(image);
    // PNG keeps transparency; a photo saved as PNG may stay too big and becomes JPEG.
    const png = format === 'png' ? small.toPNG() : null;
    return png && png.length <= MAX_IMAGE_BYTES
      ? attachment('image/png', png)
      : attachment('image/jpeg', small.toJPEG(JPEG_QUALITY));
  }
  throw new Error('Unsupported picture format');
}
