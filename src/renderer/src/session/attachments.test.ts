import { describe, expect, it } from 'vitest';
import { MAX_CONVERTED_IMAGE_BYTES, MAX_IMAGE_BYTES } from '../../../shared/ipc';
import { imageRoute, imageUrl } from './attachments';

describe('imageRoute', () => {
  it('reads supported images within the limit as they are', () => {
    expect(imageRoute({ type: 'image/png', size: 100, name: 'a.png' })).toBe('read');
    expect(imageRoute({ type: 'image/webp', size: MAX_IMAGE_BYTES, name: 'a.webp' })).toBe('read');
  });

  it('converts HEIC by its type or by its name', () => {
    expect(imageRoute({ type: 'image/heic', size: 100, name: 'IMG_1.HEIC' })).toBe('convert');
    expect(imageRoute({ type: '', size: 100, name: 'IMG_1.HEIC' })).toBe('convert');
    expect(imageRoute({ type: '', size: 100, name: 'photo.heif' })).toBe('convert');
  });

  it('converts PNG and JPEG over the limit, not GIF or WebP', () => {
    const size = MAX_IMAGE_BYTES + 1;
    expect(imageRoute({ type: 'image/jpeg', size, name: 'a.jpg' })).toBe('convert');
    expect(imageRoute({ type: 'image/png', size, name: 'a.png' })).toBe('convert');
    expect(imageRoute({ type: 'image/gif', size, name: 'a.gif' })).toBe('reject');
    expect(imageRoute({ type: 'image/webp', size, name: 'a.webp' })).toBe('reject');
  });

  it('rejects other files and files too large to convert', () => {
    expect(imageRoute({ type: 'application/pdf', size: 100, name: 'a.pdf' })).toBe('reject');
    expect(imageRoute({ type: 'image/svg+xml', size: 100, name: 'a.svg' })).toBe('reject');
    expect(imageRoute({ type: 'image/tiff', size: 100, name: 'a.tiff' })).toBe('reject');
    const huge = MAX_CONVERTED_IMAGE_BYTES + 1;
    expect(imageRoute({ type: 'image/heic', size: huge, name: 'a.heic' })).toBe('reject');
  });
});

describe('imageUrl', () => {
  it('builds a data URL', () => {
    expect(imageUrl({ mediaType: 'image/png', data: 'AA' })).toBe('data:image/png;base64,AA');
  });
});
