import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '../../shared/agent/events';
import { collectOthers, parseAccountList } from './others';

const link = (name: string) => `https://claude.ai/artifact/${name}`;
const saved = (name: string): AgentEvent => ({
  type: 'artifact_saved',
  toolUseId: 't',
  artifact: { url: link(name), title: name, updated: false, version: 3, private: false },
});
const past = (name: string, at: number, cwd: string) => ({
  sessionId: 's',
  at,
  cwd,
  event: saved(name),
});
const none = { cwd: '/here', own: [], projects: [], events: [], account: null, deleted: [] };
const names = (list: { title: string }[]) => list.map(({ title }) => title);

describe('collectOthers', () => {
  it('lists other projects with their folders and leaves this one out', () => {
    const others = collectOthers({
      ...none,
      own: [{ url: link('shared'), title: 'shared', updatedAt: 5 }],
      projects: [
        { path: '/b', artifacts: [{ url: link('stored'), title: 'stored', updatedAt: 30 }] },
      ],
      events: [past('mine', 1, '/here'), past('shared', 5, '/a'), past('past', 20, '/a')],
    });
    expect(others.map(({ title, project }) => [title, project])).toEqual([
      ['stored', '/b'],
      ['past', '/a'],
    ]);
  });

  it('keeps what the user removed from the project and drops what is gone', () => {
    const others = collectOthers({
      ...none,
      own: [
        { url: link('removed'), title: 'removed', updatedAt: 5, removedAt: 9 },
        { url: link('hidden'), title: 'hidden', updatedAt: 5, hiddenAt: 9 },
      ],
      events: [
        past('deleted', 1, '/a'),
        past('dead', 1, '/a'),
        past('hidden', 5, '/a'),
        { ...past('x', 2, '/a'), event: { type: 'artifact_deleted', ref: link('dead') } },
      ],
      deleted: [link('deleted')],
    });
    expect(names(others)).toEqual(['removed']);
  });

  it('joins the account list with what is known here', () => {
    const at = 10_000_000;
    const account = {
      at,
      artifacts: [
        { url: link('a'), title: 'Renamed', updatedAt: 5_000_000, kind: 'Docs' },
        { url: link('b'), title: 'b', updatedAt: 1001 },
        { url: link('new'), title: 'new', updatedAt: 10 },
      ],
    };
    const others = collectOthers({
      ...none,
      account,
      events: [past('a', 1000, '/a'), past('b', 1000, '/b'), past('lost', 2000, '/a')],
    });
    // "lost" is older than the list and not on it: claude.ai no longer has it.
    expect(names(others)).toEqual(['Renamed', 'b', 'new']);
    expect(others[0]).toMatchObject({ project: '/a', kind: 'Docs' });
    expect(others[0]?.version).toBeUndefined();
    expect(others[1]).toMatchObject({ version: 3, project: '/b' });

    const fresh = collectOthers({ ...none, account, events: [past('fresh', at + 1, '/a')] });
    expect(names(fresh)).toContain('fresh');
  });
});

describe('parseAccountList', () => {
  it('refuses a broken list', () => {
    expect(parseAccountList({ at: 1, artifacts: [] })).toEqual({ at: 1, artifacts: [] });
    expect(parseAccountList({ artifacts: [] })).toBeNull();
    expect(parseAccountList(undefined)).toBeNull();
  });
});
