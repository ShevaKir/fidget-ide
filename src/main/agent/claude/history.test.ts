import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { findProjectFolder, listSessions, loadTranscript } from './history';

const root = mkdtempSync(path.join(tmpdir(), 'fidget-history-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const cwd = '/work/my_project';
const folder = path.join(root, '-work-my-project');
mkdirSync(folder);

const lines = [
  { type: 'session-owner', accountUuid: 'secret' },
  { type: 'user', isMeta: true, cwd, uuid: 'm', message: { role: 'user', content: 'hidden' } },
  { type: 'user', cwd, uuid: 'c', message: { role: 'user', content: '<command>/x</command>' } },
  { type: 'user', cwd, uuid: 'u1', message: { role: 'user', content: 'Fix the bug' } },
  {
    type: 'assistant',
    parent_tool_use_id: null,
    message: {
      id: 'a1',
      content: [
        { type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'a.ts' } },
        { type: 'text', text: 'Fixed.' },
      ],
    },
  },
  {
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] },
  },
  {
    type: 'assistant',
    isSidechain: true,
    message: { id: 'a2', content: [{ type: 'text', text: 'sub' }] },
  },
  { type: 'cost-state', totalCostUSD: 0.42 },
];
writeFileSync(
  path.join(folder, 'session-1.jsonl'),
  `${lines.map((line) => JSON.stringify(line)).join('\n')}\nnot json\n`,
);
writeFileSync(path.join(folder, 'empty.jsonl'), `${JSON.stringify(lines[1])}\n`);

describe('findProjectFolder', () => {
  it('finds the folder from the working directory', () => {
    expect(findProjectFolder(cwd, root)).toBe(folder);
  });

  it('returns null for an unknown project', () => {
    expect(findProjectFolder('/nowhere', root)).toBeNull();
    expect(findProjectFolder(cwd, path.join(root, 'missing'))).toBeNull();
  });
});

describe('listSessions', () => {
  it('uses the first real prompt as the title and skips empty sessions', () => {
    const sessions = listSessions(folder);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ id: 'session-1', title: 'Fix the bug', costUsd: 0.42 });
  });
});

describe('loadTranscript', () => {
  it('rebuilds the conversation without internal messages', () => {
    const transcript = loadTranscript(folder, 'session-1');
    expect(transcript.items.map((item) => item.kind)).toEqual(['user', 'tool', 'assistant']);
    expect(transcript.items[1]).toMatchObject({ name: 'Read', output: 'ok' });
    expect(transcript).toMatchObject({ status: 'idle', turnActive: false });
  });
});
