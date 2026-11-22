/** What the file view shows besides plain code (0.3.2). */
export type PreviewKind =
  | 'image'
  | 'markdown'
  | 'table'
  | 'json'
  | 'pdf'
  | 'model'
  | 'scad'
  | 'document'
  | 'sheet'
  | 'slides';

const kinds: Record<string, PreviewKind> = {
  avif: 'image',
  bmp: 'image',
  gif: 'image',
  ico: 'image',
  jpeg: 'image',
  jpg: 'image',
  png: 'image',
  svg: 'image',
  webp: 'image',
  markdown: 'markdown',
  md: 'markdown',
  mdx: 'markdown',
  csv: 'table',
  tsv: 'table',
  json: 'json',
  pdf: 'pdf',
  docx: 'document',
  xlsx: 'sheet',
  pptx: 'slides',
  stl: 'model',
  obj: 'model',
  '3mf': 'model',
  glb: 'model',
  gltf: 'model',
  ply: 'model',
  scad: 'scad',
};

export function extensionOf(path: string): string {
  const name = path.split('/').pop() ?? path;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function previewKind(path: string): PreviewKind | null {
  return kinds[extensionOf(path)] ?? null;
}

/** Whether the file is read as text: SVG and SCAD are, other pictures, PDF and STL are not. */
export function hasSource(path: string): boolean {
  const kind = previewKind(path);
  if (kind === 'image') return extensionOf(path) === 'svg';
  return !['pdf', 'model', 'document', 'sheet', 'slides'].includes(kind ?? '');
}

/** The footer switch between preview and source; SCAD has its own modes, binary files none. */
export function hasSourceSwitch(path: string): boolean {
  return previewKind(path) !== 'scad' && previewKind(path) !== null && hasSource(path);
}

/** Whether the file can show a text diff: binary previews such as PDF and STL cannot. */
export function hasDiff(path: string): boolean {
  return hasSource(path);
}

/**
 * Splits CSV or TSV as RFC 4180 describes: quoted fields may hold the delimiter,
 * line breaks and doubled quotes. Stops after `maxRows` rows.
 */
export function parseTable(text: string, delimiter: string, maxRows: number): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length && rows.length < maxRows; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"' && field === '') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if ((field !== '' || row.length > 0) && rows.length < maxRows) rows.push([...row, field]);
  return rows;
}

/** JSON re-indented by two spaces, or null when it does not parse (then it shows as is). */
export function formatJson(text: string): string | null {
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return null;
  }
}

/**
 * A link or picture in a Markdown file, resolved against that file's folder. Null for
 * anything that is not a path inside the project: web links, anchors, `..` past the root.
 */
export function resolveRelative(from: string, link: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(link) || link.startsWith('#') || link.startsWith('//')) {
    return null;
  }
  const clean = decodeURIComponent(link.split(/[?#]/)[0] ?? '');
  if (!clean) return null;
  const parts = clean.startsWith('/') ? [] : from.split('/').slice(0, -1);
  for (const part of clean.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (parts.length === 0) return null;
      parts.pop();
    } else {
      parts.push(part);
    }
  }
  return parts.join('/') || null;
}
