import {
  imageTypes,
  MAX_CONVERTED_IMAGE_BYTES,
  MAX_IMAGE_BYTES,
  type ImageAttachment,
} from '../../../shared/ipc';

const ALLOWED_TYPES = new Set<string>(imageTypes);
const HEIF_TYPES = new Set([
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
]);
const HEIF_NAME = /\.(heic|heif)$/i;

/**
 * How a dropped, pasted or picked file becomes an attachment (D-166):
 * `read` as is, `convert` in main (HEIC, or PNG/JPEG over the limit), or `reject`.
 */
export type ImageRoute = 'read' | 'convert' | 'reject';

export function imageRoute(file: Pick<File, 'type' | 'size' | 'name'>): ImageRoute {
  if (ALLOWED_TYPES.has(file.type) && file.size <= MAX_IMAGE_BYTES) return 'read';
  if (file.size > MAX_CONVERTED_IMAGE_BYTES) return 'reject';
  // Some systems report no type for .heic, so the name counts too; main checks the bytes.
  if (HEIF_TYPES.has(file.type) || HEIF_NAME.test(file.name)) return 'convert';
  if (file.type === 'image/png' || file.type === 'image/jpeg') return 'convert';
  return 'reject';
}

/** What the file picker offers: everything `imageRoute` can take. */
export const IMAGE_ACCEPT = [...imageTypes, ...HEIF_TYPES, '.heic', '.heif'].join(',');

export function readImage(file: File): Promise<ImageAttachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the image'));
    reader.onload = () => {
      const data = String(reader.result).split(',')[1] ?? '';
      resolve({ mediaType: file.type as ImageAttachment['mediaType'], data });
    };
    reader.readAsDataURL(file);
  });
}

export async function convertImage(file: File): Promise<ImageAttachment> {
  return window.fidget.prepareImage(new Uint8Array(await file.arrayBuffer()));
}

export function imageUrl(image: ImageAttachment): string {
  return `data:${image.mediaType};base64,${image.data}`;
}
