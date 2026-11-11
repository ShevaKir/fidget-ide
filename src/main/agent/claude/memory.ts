import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { InstructionFile, InstructionScope, MemoryEntry } from '../../../shared/agent/events';

/** The CLI keeps one line per entry here and loads it into every session. */
const INDEX_FILE = 'MEMORY.md';
const MAX_DESCRIPTION_LENGTH = 150;
const MAX_SLUG_WORDS = 6;

const memoryDialog = z.object({
  folders: z.array(z.object({ kind: z.string(), path: z.string() })).optional(),
});

/** The folder for the project's auto memory, or null when the CLI has none. */
export function parseMemoryFolder(raw: unknown): string | null {
  const folder = memoryDialog.parse(raw).folders?.find((item) => item.kind === 'auto');
  return folder ? folder.path : null;
}

const memoryFiles = z.object({
  memoryFiles: z
    .array(z.object({ path: z.string(), type: z.string(), tokens: z.number() }))
    .optional(),
});

const SCOPES: Record<string, InstructionScope> = {
  Project: 'project',
  Local: 'local',
  User: 'global',
  Managed: 'managed',
};

/** Loaded CLAUDE.md files. The memory index is shown as memory, not as instructions. */
export function parseInstructionFiles(
  raw: unknown,
  memoryFolder: string | null,
): InstructionFile[] {
  const files = memoryFiles.parse(raw).memoryFiles ?? [];
  return files
    .filter((file) => !memoryFolder || !isInside(memoryFolder, file.path))
    .map((file) => ({
      path: file.path,
      name: path.basename(file.path),
      scope: SCOPES[file.type] ?? 'other',
      tokens: file.tokens,
    }));
}

function isInside(folder: string, file: string): boolean {
  const relative = path.relative(folder, file);
  return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
}

/** An entry file the agent wrote, or null for anything else, including the index. */
export function memoryEntryId(folder: string, file: string): string | null {
  const resolved = path.resolve(file);
  if (path.dirname(resolved) !== path.resolve(folder)) return null;
  const name = path.basename(resolved);
  return name.endsWith('.md') && name !== INDEX_FILE ? name : null;
}

/** Ids come from the renderer, so they must name a file in the folder and nothing else. */
function entryPath(folder: string, id: string): string {
  if (id !== path.basename(id) || !id.endsWith('.md') || id === INDEX_FILE) {
    throw new Error(`Not a memory entry: ${id}`);
  }
  return path.join(folder, id);
}

interface Parsed {
  /** Lines between the `---` markers, without them. */
  header: string[];
  body: string;
}

function split(text: string): Parsed {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines[0] !== '---') return { header: [], body: text.trim() };
  const end = lines.indexOf('---', 1);
  if (end === -1) return { header: [], body: text.trim() };
  return {
    header: lines.slice(1, end),
    body: lines
      .slice(end + 1)
      .join('\n')
      .trim(),
  };
}

function unquote(value: string): string {
  const trimmed = value.trim();
  const quoted = /^(["'])(.*)\1$/.exec(trimmed);
  return quoted ? (quoted[2] ?? '') : trimmed;
}

/** Reads `key: value` lines; enough for the CLI's flat frontmatter and `metadata.type`. */
function field(header: string[], key: string): string | null {
  const line = header.find((item) => new RegExp(`^\\s*${key}:\\s*\\S`).test(item));
  return line ? unquote(line.slice(line.indexOf(':') + 1)) : null;
}

export function parseEntry(id: string, text: string, updatedAt: number): MemoryEntry {
  const { header, body } = split(text);
  const firstLine = body.split('\n').find((line) => line.trim()) ?? '';
  return {
    id,
    title: field(header, 'name') ?? id.replace(/\.md$/, ''),
    description: field(header, 'description') ?? firstLine.trim(),
    body,
    type: field(header, 'type'),
    updatedAt,
  };
}

async function readEntry(folder: string, id: string): Promise<MemoryEntry> {
  const file = entryPath(folder, id);
  const [text, info] = await Promise.all([readFile(file, 'utf8'), stat(file)]);
  return parseEntry(id, text, info.mtimeMs);
}

/** Newest first. A folder that does not exist yet means no entries. */
export async function listMemory(folder: string): Promise<MemoryEntry[]> {
  if (!existsSync(folder)) return [];
  const names = await readdir(folder);
  const ids = names.filter((name) => memoryEntryId(folder, path.join(folder, name)) !== null);
  const entries = await Promise.all(ids.map((id) => readEntry(folder, id)));
  return entries.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function loadMemoryEntry(folder: string, id: string): Promise<MemoryEntry> {
  return readEntry(folder, id);
}

function indexPath(folder: string): string {
  return path.join(folder, INDEX_FILE);
}

async function readIndex(folder: string): Promise<string> {
  const file = indexPath(folder);
  return existsSync(file) ? readFile(file, 'utf8') : '';
}

/** Index lines link entries as `[Title](file.md)`. */
export function withoutIndexLine(index: string, id: string): string {
  const link = `](${id})`;
  return index
    .split('\n')
    .filter((line) => !line.includes(link))
    .join('\n');
}

export async function deleteMemory(folder: string, id: string): Promise<void> {
  await rm(entryPath(folder, id), { force: true });
  const index = await readIndex(folder);
  if (index) await writeFile(indexPath(folder), withoutIndexLine(index, id));
}

/** Keeps the frontmatter, so the CLI still finds the entry by its name and description. */
export function replaceBody(text: string, body: string): string {
  const { header } = split(text);
  const content = `${body.trim()}\n`;
  return header.length > 0 ? `---\n${header.join('\n')}\n---\n\n${content}` : content;
}

export async function updateMemory(folder: string, id: string, body: string): Promise<void> {
  const file = entryPath(folder, id);
  await writeFile(file, replaceBody(await readFile(file, 'utf8'), body));
}

function oneLine(text: string): string {
  const line = text.trim().split('\n')[0]?.trim() ?? '';
  return line.length > MAX_DESCRIPTION_LENGTH
    ? `${line.slice(0, MAX_DESCRIPTION_LENGTH - 1)}…`
    : line;
}

/** Latin words make a readable file name; other scripts fall back to a time stamp. */
export function entrySlug(text: string, now: number): string {
  const words = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .slice(0, MAX_SLUG_WORDS);
  return words.length >= 2 ? words.join('-') : `note-${now.toString(36)}`;
}

function quote(value: string): string {
  return JSON.stringify(value);
}

/** Same shape as the entries the agent writes, so the CLI reads both alike (D-079). */
export function newEntryText(name: string, description: string, body: string): string {
  return [
    '---',
    `name: ${name}`,
    `description: ${quote(description)}`,
    'metadata:',
    '  type: project',
    '---',
    '',
    `${body.trim()}`,
    '',
  ].join('\n');
}

export async function addMemory(folder: string, text: string, now = Date.now()): Promise<string> {
  const slug = entrySlug(text, now);
  let id = `${slug}.md`;
  for (let copy = 2; existsSync(path.join(folder, id)); copy++) id = `${slug}-${copy}.md`;

  const description = oneLine(text);
  await mkdir(folder, { recursive: true });
  await writeFile(entryPath(folder, id), newEntryText(id.replace(/\.md$/, ''), description, text));

  const index = await readIndex(folder);
  const line = `- [${description}](${id})`;
  const separator = index === '' || index.endsWith('\n') ? '' : '\n';
  await writeFile(indexPath(folder), `${index}${separator}${line}\n`);
  return id;
}
