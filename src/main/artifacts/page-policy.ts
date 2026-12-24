import path from 'node:path';

/**
 * What a page of an artifact may load when it is drawn here: the same few hosts claude.ai
 * allows (research, artifacts.md), so the picture shows what the visitor sees.
 */
const LIBRARIES = [
  'https://cdnjs.cloudflare.com',
  'https://cdn.jsdelivr.net',
  'https://unpkg.com',
  'https://cdn.tailwindcss.com',
  'https://code.jquery.com',
  'https://cdn.plot.ly',
];
const STYLES = [
  'https://fonts.googleapis.com',
  'https://cdnjs.cloudflare.com',
  'https://cdn.jsdelivr.net',
  'https://unpkg.com',
];
const FONTS = [
  'https://fonts.gstatic.com',
  'https://cdnjs.cloudflare.com',
  'https://cdn.jsdelivr.net',
  'https://unpkg.com',
];
const HOSTS = new Set([...LIBRARIES, ...STYLES, ...FONTS]);

/** The page can read the files next to it, so nothing here lets it send them anywhere. */
export const PAGE_CSP = [
  "default-src 'none'",
  `script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: ${LIBRARIES.join(' ')}`,
  `style-src 'self' 'unsafe-inline' ${STYLES.join(' ')}`,
  `font-src 'self' data: ${FONTS.join(' ')}`,
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "connect-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "form-action 'none'",
  "base-uri 'self'",
].join('; ');

export function mayLoad(url: string, ownScheme: string): boolean {
  if (!URL.canParse(url)) return false;
  const { protocol, origin } = new URL(url);
  return [`${ownScheme}:`, 'data:', 'blob:'].includes(protocol) || HOSTS.has(origin);
}

const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.htm': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.json': 'application/json',
  '.csv': 'text/csv',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

export function isPage(file: string): boolean {
  return ['.html', '.htm'].includes(path.extname(file).toLowerCase());
}

/**
 * The file behind an address of the page, or null. Only kinds of files a page is made of,
 * only from the page's own folder down, and nothing hidden, such as `.env`.
 */
export function pageFile(page: string, pathname: string): { file: string; type: string } | null {
  let relative: string;
  try {
    relative = decodeURIComponent(pathname).replace(/^\/+/, '');
  } catch {
    return null;
  }
  const folder = path.dirname(page);
  const file = path.resolve(folder, relative);
  const inside = path.relative(folder, file);
  const parts = inside.split(path.sep);
  if (!inside || path.isAbsolute(inside) || parts.some((part) => part.startsWith('.'))) return null;
  const type = TYPES[path.extname(file).toLowerCase()];
  return type ? { file, type } : null;
}
