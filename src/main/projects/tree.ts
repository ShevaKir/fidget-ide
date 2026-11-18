import { shell } from 'electron';
import { constants } from 'node:fs';
import { copyFile, cp, mkdir, readdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { BinaryContent, FileContent, ImageContent, TreeEntry } from '../../shared/files';
import { ignoredPaths } from './git';

/** Larger files are not shown: the viewer is for reading, not for logs and dumps. */
const MAX_VIEW_BYTES = 2 * 1024 * 1024;
const BINARY_SNIFF_BYTES = 8000;

/**
 * Turns a project-relative path from the renderer into an absolute one inside the project.
 * Anything that leads outside is refused: the renderer must not reach other files.
 */
export function resolveInside(root: string, relative: string): string {
  const absolute = path.resolve(root, relative);
  const inside = path.relative(root, absolute);
  if (inside.startsWith('..') || path.isAbsolute(inside)) {
    throw new Error('The path is outside the project');
  }
  return absolute;
}

/** Project-relative path with forward slashes on every platform. */
export function toRelative(root: string, absolute: string): string {
  return path.relative(root, absolute).split(path.sep).join('/');
}

/** A file or folder name typed by the user: one path segment. */
export function checkName(name: string): string {
  const trimmed = name.trim();
  if (
    !trimmed ||
    trimmed === '.' ||
    trimmed === '..' ||
    /[\\/]/.test(trimmed) ||
    trimmed.includes('\0')
  ) {
    throw new Error('Invalid name');
  }
  return trimmed;
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Folders first, then files, in natural order. Everything is listed, hidden files too (D-105). */
export async function listFolder(root: string, relative: string): Promise<TreeEntry[]> {
  const folder = resolveInside(root, relative);
  const dirents = await readdir(folder, { withFileTypes: true });
  const entries = await Promise.all(
    dirents.map(async (dirent): Promise<TreeEntry> => {
      const absolute = path.join(folder, dirent.name);
      let isFolder = dirent.isDirectory();
      if (dirent.isSymbolicLink()) {
        isFolder = await stat(absolute).then(
          (info) => info.isDirectory(),
          () => false,
        );
      }
      return {
        name: dirent.name,
        path: toRelative(root, absolute),
        kind: isFolder ? 'folder' : 'file',
        ignored: false,
      };
    }),
  );

  const ignored = await ignoredPaths(
    root,
    entries.map((entry) => entry.path),
  );
  return entries
    .map((entry) => ({ ...entry, ignored: entry.name === '.git' || ignored.has(entry.path) }))
    .sort((a, b) =>
      a.kind === b.kind ? collator.compare(a.name, b.name) : a.kind === 'folder' ? -1 : 1,
    );
}

export async function readProjectFile(root: string, relative: string): Promise<FileContent> {
  const file = resolveInside(root, relative);
  const info = await stat(file);
  if (info.size > MAX_VIEW_BYTES) return { kind: 'tooLarge', size: info.size };

  const buffer = await readFile(file);
  if (buffer.subarray(0, BINARY_SNIFF_BYTES).includes(0)) {
    return { kind: 'binary', size: info.size };
  }
  return { kind: 'text', text: buffer.toString('utf8') };
}

export async function createEntry(
  root: string,
  folder: string,
  name: string,
  kind: TreeEntry['kind'],
): Promise<string> {
  const target = resolveInside(root, path.join(folder, checkName(name)));
  if (kind === 'folder') {
    await mkdir(target);
  } else {
    // `wx` fails when the file exists instead of overwriting it.
    await writeFile(target, '', { flag: 'wx' });
  }
  return toRelative(root, target);
}

export async function renameEntry(root: string, relative: string, name: string): Promise<string> {
  const source = resolveInside(root, relative);
  const target = resolveInside(root, path.join(path.dirname(relative), checkName(name)));
  if (source === target) return relative;
  // A case-only rename on a case-insensitive disk reports the target as existing.
  const sameFile = source.toLowerCase() === target.toLowerCase();
  if (!sameFile && (await exists(target))) throw new Error('A file with this name exists');
  await rename(source, target);
  return toRelative(root, target);
}

export async function trashEntry(root: string, relative: string): Promise<void> {
  const target = resolveInside(root, relative);
  if (target === root) throw new Error('The project folder itself cannot be deleted');
  await shell.trashItem(target);
}

async function exists(file: string): Promise<boolean> {
  return stat(file).then(
    () => true,
    () => false,
  );
}

/** `name.txt`, then `name copy.txt`, `name copy 2.txt` and so on, as Finder does. */
async function freeName(folder: string, name: string): Promise<string> {
  // `extname('.gitignore')` is empty, so dotfiles keep their whole name as the base.
  const extension = path.extname(name);
  const base = name.slice(0, name.length - extension.length);
  for (let index = 0; ; index += 1) {
    const suffix = index === 0 ? '' : index === 1 ? ' copy' : ` copy ${index}`;
    const candidate = `${base}${suffix}${extension}`;
    if (!(await exists(path.join(folder, candidate)))) return candidate;
  }
}

/** Pastes a copy into `folder`, never over an existing file. */
export async function copyEntry(root: string, relative: string, folder: string): Promise<string> {
  const source = resolveInside(root, relative);
  const targetFolder = resolveInside(root, folder);
  const inside = path.relative(source, targetFolder);
  if (!inside.startsWith('..') && !path.isAbsolute(inside)) {
    throw new Error('A folder cannot be copied into itself');
  }
  const target = path.join(targetFolder, await freeName(targetFolder, path.basename(source)));
  const info = await stat(source);
  if (info.isDirectory()) {
    await cp(source, target, { recursive: true, errorOnExist: true, force: false });
  } else {
    await copyFile(source, target, constants.COPYFILE_EXCL);
  }
  return toRelative(root, target);
}

/** Image types the preview shows; SVG is safe in an <img>, where its scripts never run. */
const IMAGE_TYPES: Record<string, string> = {
  avif: 'image/avif',
  bmp: 'image/bmp',
  gif: 'image/gif',
  ico: 'image/x-icon',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  svg: 'image/svg+xml',
  webp: 'image/webp',
};

/** Larger images are shown by the system viewer instead. */
const MAX_IMAGE_BYTES = 30 * 1024 * 1024;

/**
 * An image as a data URL: the renderer's CSP allows `data:` images and nothing from
 * the disk, so the preview never reaches files on its own.
 */
export async function readProjectImage(root: string, relative: string): Promise<ImageContent> {
  const file = resolveInside(root, relative);
  const type = IMAGE_TYPES[path.extname(file).slice(1).toLowerCase()];
  const info = await stat(file);
  if (!type) throw new Error('Not an image');
  if (info.size > MAX_IMAGE_BYTES) return { kind: 'tooLarge', size: info.size };
  const data = await readFile(file);
  return { kind: 'image', url: `data:${type};base64,${data.toString('base64')}`, size: info.size };
}

/** PDF and 3D models: above this the system viewer is the better tool. */
const MAX_BINARY_BYTES = 100 * 1024 * 1024;

export async function readProjectBinary(root: string, relative: string): Promise<BinaryContent> {
  const file = resolveInside(root, relative);
  const info = await stat(file);
  if (info.size > MAX_BINARY_BYTES) return { kind: 'tooLarge', size: info.size };
  return { kind: 'binary', data: new Uint8Array(await readFile(file)) };
}
