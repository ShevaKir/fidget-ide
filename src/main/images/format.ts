/** Formats told apart by their first bytes, not by the name or the type the OS reports. */
export type SniffedFormat = 'png' | 'jpeg' | 'gif' | 'webp' | 'heif' | null;

// Major brands of HEIF stills and sequences (ISO/IEC 23008-12); AVIF uses `avif`/`avis`.
const HEIF_BRANDS = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1']);

function ascii(bytes: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...bytes.subarray(start, end));
}

export function sniffImage(bytes: Uint8Array): SniffedFormat {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0x89 && ascii(bytes, 1, 4) === 'PNG') return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (ascii(bytes, 0, 4) === 'GIF8') return 'gif';
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'webp';
  if (ascii(bytes, 4, 8) === 'ftyp' && HEIF_BRANDS.has(ascii(bytes, 8, 12))) return 'heif';
  return null;
}

/**
 * Claude scales pictures down to about this long edge anyway, so a bigger one only costs
 * bytes: the request limit is 5 MB per picture.
 */
export const MAX_EDGE = 1568;

export function fitSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** nativeImage bitmaps are BGRA (Skia N32) on every desktop platform; swaps in place. */
export function rgbaToBgra(pixels: Uint8Array): Uint8Array {
  for (let i = 0; i + 2 < pixels.length; i += 4) {
    const red = pixels[i] ?? 0;
    pixels[i] = pixels[i + 2] ?? 0;
    pixels[i + 2] = red;
  }
  return pixels;
}
