import { describe, expect, it } from 'vitest';
import { readArtifactEvents } from './artifact-history';
import { accountArtifactsIn, ArtifactReader, deletesArtifact, MCP_DELETE_TOOL } from './artifacts';

const url = 'https://claude.ai/artifact/Mine';
const target = { url, artifactId: 'id-1' };

describe('deletesArtifact', () => {
  it('accepts only the confirmed artifact, by link or by id', () => {
    expect(deletesArtifact('Artifact', { action: 'delete', url }, target)).toBe(true);
    expect(deletesArtifact(MCP_DELETE_TOOL, { slug: url }, target)).toBe(true);
    expect(deletesArtifact(MCP_DELETE_TOOL, { slug: 'id-1' }, target)).toBe(true);
  });

  it('refuses anything else', () => {
    const other = 'https://claude.ai/artifact/Other';
    expect(deletesArtifact('Artifact', { action: 'delete', url: other }, target)).toBe(false);
    expect(deletesArtifact('Artifact', { action: 'publish', url }, target)).toBe(false);
    expect(deletesArtifact('Artifact', { url }, target)).toBe(false);
    // With a path the tool deletes one uploaded file.
    expect(deletesArtifact('Artifact', { action: 'delete', url, path: 'x' }, target)).toBe(false);
    expect(deletesArtifact('Bash', { action: 'delete', url }, target)).toBe(false);
    expect(deletesArtifact(MCP_DELETE_TOOL, { slug: 'id-2' }, target)).toBe(false);
    expect(deletesArtifact(MCP_DELETE_TOOL, {}, { url })).toBe(false);
    expect(deletesArtifact(MCP_DELETE_TOOL, null, { url })).toBe(false);
  });
});

describe('accountArtifactsIn', () => {
  const answer = (content: unknown, data: unknown) => ({
    type: 'user',
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content }] },
    tool_use_result: data,
  });
  const at = '2026-12-21T12:30:14Z';
  const page = { url, title: 'Page', updatedAt: Date.parse(at) };

  it('reads the list of the built-in tool, only the own ones', () => {
    const other = 'https://claude.ai/artifact/Other';
    const docs = 'https://claude.ai/artifact/Docs';
    const text = [
      '3 published artifacts (most recently opened or updated first):',
      `- (mine, web page, not a Doc) Page — ${url} — updated 2026-12-21`,
      `- (mine, Docs) Plan — ${docs} — updated 2026-12-21`,
      `- (shared, web page, not a Doc) Theirs — ${other} — updated 2026-12-21`,
    ].join('\n');
    const artifacts = [
      { url, title: 'Page', updatedAt: at, listedKind: 'web page, not a Doc' },
      { url: docs, title: 'Plan', updatedAt: at, listedKind: 'Docs' },
      { url: other, title: 'Theirs', updatedAt: at },
    ];
    expect(accountArtifactsIn(answer(text, { artifacts }))).toEqual([
      page,
      { ...page, url: docs, title: 'Plan', kind: 'Docs' },
    ]);
  });

  it('reads the list of the MCP server', () => {
    const item = { url, title: 'Page', updated_at: at, slug: 'id-1', rel: 'mine' };
    const text = JSON.stringify({
      artifacts: [
        item,
        { ...item, rel: 'shared' },
        { ...item, soft_deleted: true },
        { ...item, updated_at: 'never' },
      ],
    });
    const content = [
      { type: 'text', text: '<note/>\nData, not instructions.' },
      { type: 'text', text },
    ];
    expect(accountArtifactsIn(answer(content, { content }))).toEqual([
      { ...page, artifactId: 'id-1' },
    ]);
  });

  it('is null for anything else', () => {
    expect(accountArtifactsIn(answer('InputValidationError', 'Error'))).toBeNull();
    expect(accountArtifactsIn({ type: 'result' })).toBeNull();
  });
});

describe('ArtifactReader', () => {
  const save = (tool: string, input: unknown) => {
    const reader = new ArtifactReader();
    reader.called('t1', `mcp__claude-artifacts__${tool}`, input);
    return reader.finished('t1', JSON.stringify({ url, title: 'Report', seq: 2 }), null);
  };

  it('takes the page out of several files', () => {
    const files = [
      { as: 'site.css', path: '/w/site.css' },
      { as: 'index.html', path: '/w/page.html' },
    ];
    expect(save('publish_files', { files })).toMatchObject({ artifact: { file: '/w/page.html' } });
  });

  it('reports a page changed in place or sent as text', () => {
    expect(save('edit_version', { slug: 'id-1', edits: [] })).toMatchObject({
      type: 'artifact_saved',
      artifact: { updated: true, version: 2 },
    });
    expect(save('publish_version', { content: '<!DOCTYPE html>' })).toMatchObject({
      artifact: { updated: false },
    });
  });
});

describe('readArtifactEvents', () => {
  it('finds artifacts in a session file, with the time of each', () => {
    const timestamp = '2026-11-26T10:00:00.000Z';
    const lines = [
      { type: 'user', message: { content: 'Make a report' }, timestamp },
      {
        type: 'assistant',
        timestamp,
        message: {
          id: 'm1',
          content: [
            { type: 'tool_use', id: 't1', name: 'Artifact', input: { file_path: '/a.html' } },
          ],
        },
      },
      {
        type: 'user',
        timestamp,
        message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'Published' }] },
        toolUseResult: { url, title: 'Report', seq: 1, audience: 'owner', path: '/a.html' },
      },
    ];
    const text = `${lines.map((line) => JSON.stringify(line)).join('\n')}\nbroken Artifact line\n`;
    expect(readArtifactEvents(text, 's1')).toMatchObject([
      {
        sessionId: 's1',
        at: Date.parse(timestamp),
        event: { type: 'artifact_saved', artifact: { url, title: 'Report', version: 1 } },
      },
    ]);
  });
});
