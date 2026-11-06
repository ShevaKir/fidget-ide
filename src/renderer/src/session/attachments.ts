import type { ImageAttachment } from '../../../shared/ipc';

const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export function isSupportedImage(file: Pick<File, 'type' | 'size'>): boolean {
  return ALLOWED_TYPES.has(file.type) && file.size <= MAX_IMAGE_BYTES;
}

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

export function imageUrl(image: ImageAttachment): string {
  return `data:${image.mediaType};base64,${image.data}`;
}
