import { describe, expect, it } from 'vitest';
import { MAX_IMAGE_BYTES, imageUrl, isSupportedImage } from './attachments';

describe('isSupportedImage', () => {
  it('accepts images within the limit', () => {
    expect(isSupportedImage({ type: 'image/png', size: 100 })).toBe(true);
  });

  it('rejects other files and oversized images', () => {
    expect(isSupportedImage({ type: 'application/pdf', size: 100 })).toBe(false);
    expect(isSupportedImage({ type: 'image/svg+xml', size: 100 })).toBe(false);
    expect(isSupportedImage({ type: 'image/png', size: MAX_IMAGE_BYTES + 1 })).toBe(false);
  });
});

describe('imageUrl', () => {
  it('builds a data URL', () => {
    expect(imageUrl({ mediaType: 'image/png', data: 'AA' })).toBe('data:image/png;base64,AA');
  });
});
