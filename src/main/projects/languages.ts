import { execa } from 'execa';
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import type { LanguageStats } from '../../shared/files';
import { languageOf } from './language-table';

/**
 * Language statistics for the status bar (0.2.8, D-125): bytes per language, as GitHub
 * counts them. In a repository the files come from git, so `.gitignore` applies; outside
 * one the folder is walked with a built-in list of folders to skip.
 */

/** Folders GitHub treats as vendored, generated or documentation; skipped everywhere. */
const SKIPPED_FOLDERS = new Set([
  '.git',
  'node_modules',
  'bower_components',
  'jspm_packages',
  'vendor',
  'vendors',
  'third_party',
  'third-party',
  'thirdparty',
  'external',
  'Pods',
  'Carthage',
  '.yarn',
  '.pnpm-store',
  'dist',
  'build',
  'out',
  'bin',
  'obj',
  'target',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.output',
  '.turbo',
  '.cache',
  'coverage',
  '__pycache__',
  '.venv',
  'venv',
  '.tox',
  '.gradle',
  '.idea',
  '.vscode',
  'DerivedData',
  'docs',
  'doc',
  'documentation',
  'examples',
]);

/** Generated files GitHub leaves out even when they are committed. */
const GENERATED_FILE =
  /(\.min\.(js|css)|\.bundle\.js|-bundle\.js|\.pb\.go|_pb2\.py|\.designer\.cs|\.g\.dart|\.freezed\.dart)$/i;

/** Enough for any real project; a walk past it stops and counts what it saw. */
const MAX_FILES = 200_000;
const STAT_BATCH = 64;

/** Whether a project-relative path counts at all: not vendored, generated or docs. */
export function counted(relative: string): boolean {
  const parts = relative.split('/');
  const name = parts.pop() ?? '';
  if (parts.some((part) => SKIPPED_FOLDERS.has(part))) return false;
  return !GENERATED_FILE.test(name);
}

/** Tracked and untracked files git does not ignore, relative to the project folder. */
async function gitFiles(root: string): Promise<string[] | null> {
  try {
    const { stdout } = await execa(
      'git',
      ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
      { cwd: root, maxBuffer: 256 * 1024 * 1024 },
    );
    return stdout.split('\0').filter(Boolean);
  } catch {
    return null;
  }
}

async function walk(root: string): Promise<string[]> {
  const files: string[] = [];
  const queue = [''];
  while (queue.length > 0 && files.length < MAX_FILES) {
    const folder = queue.shift() ?? '';
    const entries = await readdir(path.join(root, folder), { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const relative = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!SKIPPED_FOLDERS.has(entry.name)) queue.push(relative);
      } else if (entry.isFile()) {
        files.push(relative);
      }
    }
  }
  return files;
}

export async function languageStats(root: string): Promise<LanguageStats> {
  const files = ((await gitFiles(root)) ?? (await walk(root))).slice(0, MAX_FILES);
  const totals = new Map<string, { color: string; bytes: number; files: number }>();
  const candidates = files.flatMap((relative) => {
    if (!counted(relative)) return [];
    const language = languageOf(relative.slice(relative.lastIndexOf('/') + 1));
    return language ? [{ relative, language }] : [];
  });
  // Sizes in batches: many files at once, without one promise per file of a huge repository.
  for (let start = 0; start < candidates.length; start += STAT_BATCH) {
    const batch = candidates.slice(start, start + STAT_BATCH);
    const sizes = await Promise.all(
      batch.map(({ relative }) =>
        stat(path.join(root, relative)).then(
          (info) => (info.isFile() ? info.size : 0),
          () => 0,
        ),
      ),
    );
    batch.forEach(({ language }, index) => {
      const size = sizes[index] ?? 0;
      if (size === 0) return;
      const total = totals.get(language.name) ?? { color: language.color, bytes: 0, files: 0 };
      total.bytes += size;
      total.files += 1;
      totals.set(language.name, total);
    });
  }
  const languages = [...totals]
    .map(([name, total]) => ({ name, ...total }))
    .sort((a, b) => b.bytes - a.bytes);
  return { languages, totalBytes: languages.reduce((sum, item) => sum + item.bytes, 0) };
}

/**
 * One count at a time per project: a request during a count gets that count, and one more
 * follows it if something changed meanwhile, so a burst of edits costs two counts at most.
 */
interface Counter {
  running: Promise<LanguageStats> | null;
  again: Promise<LanguageStats> | null;
}
const counters = new Map<string, Counter>();

export function requestLanguageStats(root: string): Promise<LanguageStats> {
  const counter = counters.get(root) ?? { running: null, again: null };
  counters.set(root, counter);
  if (!counter.running) {
    counter.running = languageStats(root).finally(() => {
      counter.running = null;
    });
    return counter.running;
  }
  counter.again ??= counter.running
    .catch(() => undefined)
    .then(() => {
      counter.again = null;
      return requestLanguageStats(root);
    });
  return counter.again;
}
