import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addMemory,
  deleteMemory,
  entrySlug,
  listMemory,
  memoryEntryId,
  parseEntry,
  parseInstructionFiles,
  parseMemoryFolder,
  updateMemory,
  withoutIndexLine,
} from './memory';

// Written by the agent in the 0.2.0 recording.
const recordedEntry = [
  '---',
  'name: probe-project-indentation',
  'description: Probe project uses tabs for indentation, not spaces',
  'metadata:',
  '  type: project',
  '---',
  '',
  'The probe project uses tabs for indentation.',
  '',
].join('\n');

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(path.join(tmpdir(), 'fidget-memory-'));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe('memory answers from the CLI', () => {
  it('finds the auto memory folder', () => {
    const raw = {
      files: [],
      folders: [{ kind: 'auto', path: '/home/user/.claude/projects/-p/memory/', label: '' }],
      memories: [],
    };
    expect(parseMemoryFolder(raw)).toBe('/home/user/.claude/projects/-p/memory/');
    expect(parseMemoryFolder({ folders: [] })).toBeNull();
  });

  it('lists instruction files without the memory index', () => {
    const raw = {
      memoryFiles: [
        { path: '/p/CLAUDE.md', type: 'Project', tokens: 25 },
        { path: '/home/u/.claude/CLAUDE.md', type: 'User', tokens: 300 },
        { path: '/m/memory/MEMORY.md', type: 'AutoMem', tokens: 40 },
      ],
    };
    expect(parseInstructionFiles(raw, '/m/memory/')).toEqual([
      { path: '/p/CLAUDE.md', name: 'CLAUDE.md', scope: 'project', tokens: 25 },
      { path: '/home/u/.claude/CLAUDE.md', name: 'CLAUDE.md', scope: 'global', tokens: 300 },
    ]);
  });
});

describe('memory entries', () => {
  it('reads the frontmatter the agent writes', () => {
    expect(parseEntry('probe.md', recordedEntry, 1)).toEqual({
      id: 'probe.md',
      title: 'probe-project-indentation',
      description: 'Probe project uses tabs for indentation, not spaces',
      body: 'The probe project uses tabs for indentation.',
      type: 'project',
      updatedAt: 1,
    });
  });

  it('falls back to the first line without frontmatter', () => {
    const entry = parseEntry('plain.md', 'Use pnpm.\n\nMore.', 1);
    expect(entry.title).toBe('plain');
    expect(entry.description).toBe('Use pnpm.');
  });

  it('only treats entry files in the folder as entries', () => {
    expect(memoryEntryId(folder, path.join(folder, 'a.md'))).toBe('a.md');
    expect(memoryEntryId(folder, path.join(folder, 'MEMORY.md'))).toBeNull();
    expect(memoryEntryId(folder, path.join(folder, 'sub', 'a.md'))).toBeNull();
    expect(memoryEntryId(folder, path.join(folder, 'notes.txt'))).toBeNull();
  });

  it('lists entries and skips the index', async () => {
    writeFileSync(path.join(folder, 'probe.md'), recordedEntry);
    writeFileSync(path.join(folder, 'MEMORY.md'), '- [Probe](probe.md) — tabs\n');
    const entries = await listMemory(folder);
    expect(entries.map((entry) => entry.id)).toEqual(['probe.md']);
    expect(await listMemory(path.join(folder, 'missing'))).toEqual([]);
  });

  it('deletes the file and its index line', async () => {
    writeFileSync(path.join(folder, 'probe.md'), recordedEntry);
    writeFileSync(
      path.join(folder, 'MEMORY.md'),
      '- [Probe](probe.md) — tabs\n- [Other](other.md)\n',
    );
    await deleteMemory(folder, 'probe.md');
    expect(existsSync(path.join(folder, 'probe.md'))).toBe(false);
    expect(readFileSync(path.join(folder, 'MEMORY.md'), 'utf8')).toBe('- [Other](other.md)\n');
  });

  it('refuses ids outside the folder', async () => {
    await expect(deleteMemory(folder, '../secret.md')).rejects.toThrow('Not a memory entry');
    await expect(deleteMemory(folder, 'MEMORY.md')).rejects.toThrow('Not a memory entry');
  });

  it('changes the text and keeps the frontmatter', async () => {
    writeFileSync(path.join(folder, 'probe.md'), recordedEntry);
    await updateMemory(folder, 'probe.md', 'Two spaces now.');
    const [entry] = await listMemory(folder);
    expect(entry?.body).toBe('Two spaces now.');
    expect(entry?.title).toBe('probe-project-indentation');
  });

  it('adds an entry and an index line', async () => {
    const memory = path.join(folder, 'memory');
    const id = await addMemory(memory, 'Run tests with npm test before commits');
    expect(id).toBe('run-tests-with-npm-test-before.md');
    const [entry] = await listMemory(memory);
    expect(entry).toMatchObject({
      description: 'Run tests with npm test before commits',
      type: 'project',
    });
    expect(readFileSync(path.join(memory, 'MEMORY.md'), 'utf8')).toBe(
      `- [Run tests with npm test before commits](${id})\n`,
    );
    expect(await addMemory(memory, 'Run tests with npm test before commits')).toBe(
      'run-tests-with-npm-test-before-2.md',
    );
  });

  it('names entries in other scripts by time', () => {
    expect(entrySlug('Запускати тести перед комітом', 36)).toBe('note-10');
  });

  it('removes only the matching index line', () => {
    expect(withoutIndexLine('- [A](a.md)\n- [B](b.md)', 'a.md')).toBe('- [B](b.md)');
  });
});
