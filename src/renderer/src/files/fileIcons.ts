import { extensionIcons, fileNameIcons, folderIcons } from './iconMap';

/**
 * Icons are small SVG files (about 700 bytes) that ship with the app as separate files:
 * the renderer keeps `assetsInlineLimit: 0` for fonts. An <img> loads one from the app
 * folder once and the browser caches it.
 */
const urls = import.meta.glob<string>('./icons/*.svg', {
  eager: true,
  query: '?url',
  import: 'default',
});

function url(name: string): string {
  return urls[`./icons/${name}.svg`] ?? urls['./icons/file.svg'] ?? '';
}

/** A file's icon: its whole name first (`package.json`), then its extension. */
export function fileIconUrl(name: string): string {
  const lower = name.toLowerCase();
  const byName = fileNameIcons[lower];
  if (byName) return url(byName);
  const dot = lower.lastIndexOf('.');
  // `.env` has no base name; its "extension" still says what it is.
  const extension = dot === -1 ? '' : lower.slice(dot + 1);
  return url(extensionIcons[extension] ?? 'file');
}

export function folderIconUrl(name: string, open: boolean): string {
  const icon = folderIcons[name.toLowerCase()] ?? 'folder';
  return url(open ? `${icon}-open` : icon);
}
