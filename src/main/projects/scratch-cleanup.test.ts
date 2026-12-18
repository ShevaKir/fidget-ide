import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  claudeProjectFolder,
  expiredScratch,
  lastTranscriptWrite,
  removeClaudeData,
  type ClaudeDataPaths,
} from './scratch-cleanup';

const SESSION = '0c65fe9b-b1dc-4e55-8ea8-0f39810387e0';
const HOUR = 60 * 60 * 1000;

let root: string;
let paths: ClaudeDataPaths;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'fidget-scratch-'));
  const configDir = path.join(root, 'config');
  paths = { configDir, projectsRoot: path.join(configDir, 'projects') };
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function encoded(cwd: string): string {
  return path.join(paths.projectsRoot, cwd.replace(/[^a-zA-Z0-9]/g, '-'));
}

/** Writes a transcript and the per-session folders the CLI keeps for it. */
function session(cwd: string, recordedCwd = cwd, id = SESSION): string {
  const folder = encoded(cwd);
  mkdirSync(path.join(folder, id), { recursive: true });
  mkdirSync(path.join(folder, 'memory'), { recursive: true });
  const line = { type: 'user', cwd: recordedCwd, message: { content: 'hello' } };
  writeFileSync(path.join(folder, `${id}.jsonl`), `${JSON.stringify(line)}\n`);
  mkdirSync(path.join(paths.configDir, 'file-history', id), { recursive: true });
  mkdirSync(path.join(paths.configDir, 'session-env', id), { recursive: true });
  return folder;
}

describe('claudeProjectFolder', () => {
  it('finds the folder whose transcripts name the same cwd', async () => {
    const cwd = '/data/Fidget IDE/scratch/2026-12-18-1432-a3f9';
    const folder = session(cwd);
    expect(await claudeProjectFolder(cwd, paths.projectsRoot)).toBe(folder);
  });

  it('refuses a folder that encodes the same but belongs to another path', async () => {
    const cwd = '/data/Fidget IDE/scratch/one';
    session(cwd, '/data/Fidget-IDE/scratch/one');
    expect(await claudeProjectFolder(cwd, paths.projectsRoot)).toBeNull();
  });

  it('finds nothing without a folder', async () => {
    expect(await claudeProjectFolder('/data/none', paths.projectsRoot)).toBeNull();
  });
});

describe('removeClaudeData', () => {
  it('deletes the transcripts, memory, file history and session environment', async () => {
    const cwd = '/data/scratch/a';
    const folder = session(cwd);
    const other = session('/data/other', '/data/other', '11111111-2222-3333-4444-555555555555');

    await removeClaudeData(cwd, paths);

    expect(existsSync(folder)).toBe(false);
    expect(existsSync(path.join(paths.configDir, 'file-history', SESSION))).toBe(false);
    expect(existsSync(path.join(paths.configDir, 'session-env', SESSION))).toBe(false);
    expect(existsSync(other)).toBe(true);
    expect(
      existsSync(
        path.join(paths.configDir, 'file-history', '11111111-2222-3333-4444-555555555555'),
      ),
    ).toBe(true);
  });

  it('leaves another path’s history alone', async () => {
    const cwd = '/data/scratch/b';
    const folder = session(cwd, '/data/scratch-b');
    await removeClaudeData(cwd, paths);
    expect(existsSync(folder)).toBe(true);
  });
});

describe('expiredScratch', () => {
  const now = 100 * HOUR;
  const ttl = 24 * HOUR;

  it('expires a day after the last use, by the later of closing and the transcript', async () => {
    const records = {
      '/old': { lastActiveAt: now - 25 * HOUR },
      '/recent': { lastActiveAt: now - 2 * HOUR },
      '/talked': { lastActiveAt: now - 30 * HOUR },
    };
    const writes: Record<string, number> = { '/talked': now - HOUR };
    const expired = await expiredScratch(records, {
      now,
      ttl,
      isOpen: () => false,
      lastWrite: async (folder) => writes[folder] ?? 0,
    });
    expect(expired).toEqual(['/old']);
  });

  it('never expires a folder whose window is open', async () => {
    const expired = await expiredScratch(
      { '/open': { lastActiveAt: 0 } },
      { now, ttl, isOpen: () => true, lastWrite: async () => 0 },
    );
    expect(expired).toEqual([]);
  });
});

describe('lastTranscriptWrite', () => {
  it('reads the newest transcript time', async () => {
    const cwd = '/data/scratch/c';
    const folder = session(cwd);
    const when = new Date('2026-12-01T10:00:00Z');
    utimesSync(path.join(folder, `${SESSION}.jsonl`), when, when);
    expect(await lastTranscriptWrite(cwd, paths)).toBe(when.getTime());
  });
});
