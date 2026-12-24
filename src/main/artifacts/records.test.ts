import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '../../shared/agent/events';
import {
  applyArtifactEvent,
  dropArtifact,
  isShown,
  parseArtifacts,
  type ArtifactBook,
} from './records';

const url = 'https://claude.ai/artifact/a';
const empty: ArtifactBook = { artifacts: [], deleted: [] };

function saved(version: number, artifactId?: string): AgentEvent {
  return {
    type: 'artifact_saved',
    toolUseId: `t${version}`,
    artifact: {
      url,
      title: `Report ${version}`,
      updated: version > 1,
      version,
      private: false,
      ...(artifactId ? { artifactId } : {}),
    },
  };
}

describe('applyArtifactEvent', () => {
  it('keeps one record per link; an older event read later does not win', () => {
    let book = applyArtifactEvent(empty, saved(2), { sessionId: 's2', at: 200 });
    book = applyArtifactEvent(book, saved(1, 'id-1'), { sessionId: 's1', at: 100 });
    expect(book.artifacts).toEqual([
      { url, title: 'Report 2', version: 2, sessionId: 's2', updatedAt: 200, artifactId: 'id-1' },
    ]);
  });

  it('forgets a deleted artifact for good, by link or by id', () => {
    const at = { sessionId: 's', at: 100 };
    const book = applyArtifactEvent(empty, saved(1, 'id-1'), at);
    const gone = applyArtifactEvent(book, { type: 'artifact_deleted', ref: 'id-1' }, at);
    expect(gone).toEqual({ artifacts: [], deleted: [url] });
    // History on disk still tells about it.
    expect(applyArtifactEvent(gone, saved(1), at)).toEqual(gone);
    const listed: AgentEvent = {
      type: 'artifacts_listed',
      artifacts: [{ url, title: 'Report', updatedAt: 300 }],
    };
    expect(applyArtifactEvent(gone, listed, at)).toEqual(gone);
    expect(dropArtifact(gone, url).deleted).toEqual([url]);
  });

  it('shows a hidden artifact again only when it changes', () => {
    const book = applyArtifactEvent(empty, saved(1), { sessionId: 's', at: 100 });
    const hidden = {
      ...book,
      artifacts: book.artifacts.map((record) => ({ ...record, hiddenAt: 150 })),
    };
    const reread = applyArtifactEvent(hidden, saved(1), { sessionId: 's', at: 101 });
    expect(reread.artifacts.filter(isShown)).toEqual([]);
    const changed = applyArtifactEvent(reread, saved(2), { sessionId: 's', at: 200 });
    expect(changed.artifacts.filter(isShown)).toHaveLength(1);
  });
});

describe('parseArtifacts', () => {
  it('drops broken records and keeps the rest', () => {
    const good = { url, title: 'Report', updatedAt: 1 };
    expect(parseArtifacts([good, { url: 1 }, null])).toEqual([good]);
    expect(parseArtifacts('broken')).toEqual([]);
  });
});
