import { nativeImage, type NativeImage } from 'electron';

/**
 * A ring with a dot, drawn in code so the tray needs no image file.
 * macOS takes a black template image and tints it for the menu bar;
 * other systems get a grey that reads on light and dark taskbars.
 */
export function createTrayIcon(): NativeImage {
  const template = process.platform === 'darwin';
  const shade = template ? 0 : 0xa0;
  const image = nativeImage.createEmpty();
  for (const scaleFactor of [1, 2]) {
    const size = 16 * scaleFactor;
    image.addRepresentation({
      scaleFactor,
      width: size,
      height: size,
      buffer: drawRing(size, shade),
    });
  }
  if (template) image.setTemplateImage(true);
  return image;
}

function drawRing(size: number, shade: number): Buffer {
  const pixels = Buffer.alloc(size * size * 4);
  const centre = size / 2;
  const unit = size / 16;
  const ringRadius = 6 * unit;
  const ringHalfWidth = 1.1 * unit;
  const dotRadius = 2.2 * unit;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const distance = Math.hypot(x + 0.5 - centre, y + 0.5 - centre);
      // One pixel of soft edge keeps the shapes smooth.
      const ring = coverage(ringHalfWidth - Math.abs(distance - ringRadius));
      const dot = coverage(dotRadius - distance);
      const alpha = Math.round(Math.max(ring, dot) * 255);
      const offset = (y * size + x) * 4;
      // Grey channels are equal, so the BGRA and RGBA orders give the same picture.
      pixels[offset] = shade;
      pixels[offset + 1] = shade;
      pixels[offset + 2] = shade;
      pixels[offset + 3] = alpha;
    }
  }
  return pixels;
}

function coverage(signedDistance: number): number {
  return Math.min(1, Math.max(0, signedDistance + 0.5));
}
