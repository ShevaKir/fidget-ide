import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  controlAnswer,
  createRefresher,
  observedModelSource,
  parseContextUsage,
  parseUsage,
  parsePlan,
  parseAgents,
  parseHooks,
  parseMcpStatus,
  parseSkills,
  parsePermissionRules,
  parseSettings,
  resolveModelSource,
} from './inspector';

interface Line {
  dir: string;
  msg: { type?: string; request?: { subtype?: string }; request_id?: string };
}

/** Pairs each recorded query with its answer. */
function answersTo(fixture: string, subtype: string): unknown[] {
  const url = new URL(`../../../../tests/fixtures/claude/${fixture}.jsonl`, import.meta.url);
  const lines = readFileSync(url, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Line);
  const ids = lines
    .filter((line) => line.dir === 'in' && line.msg.request?.subtype === subtype)
    .map((line) => line.msg.request_id);
  return lines.flatMap((line) => {
    const answer = controlAnswer.safeParse(line.msg);
    return answer.success && ids.includes(answer.data.response.request_id)
      ? [answer.data.response.response]
      : [];
  });
}

describe('Inspector queries on recorded sessions', () => {
  it('groups the context categories and keeps the CLI total', () => {
    const usage = parseContextUsage(
      answersTo('permission-rules-diff-plan', 'get_context_usage').at(-1),
    );
    expect(usage).toMatchObject({ usedTokens: 23765, maxTokens: 1000000, percent: 2 });

    const tokens = Object.fromEntries(usage.categories.map((item) => [item.id, item.tokens]));
    expect(tokens).toEqual({ system: 13629, instructions: 82, files: 93, conversation: 9961 });
    expect(usage.categories.reduce((sum, item) => sum + item.tokens, 0)).toBe(usage.usedTokens);
  });

  it('reads the auto-compact window and where it came from (CLI 2.1.336)', () => {
    const [plain, flag, off] = answersTo('autocompact-window', 'get_context_usage').map(
      parseContextUsage,
    );
    expect(plain).toMatchObject({
      maxTokens: 1000000,
      autocompact: { enabled: true, threshold: 967000, source: 'model' },
    });
    expect(flag).toMatchObject({
      maxTokens: 200000,
      autocompact: { enabled: true, threshold: 167000, source: 'custom' },
    });
    expect(off).toMatchObject({
      maxTokens: 1000000,
      autocompact: { enabled: false, threshold: null },
    });
  });

  it('takes the model window as the source when an older CLI does not name one (2.1.318)', () => {
    const usage = parseContextUsage(
      answersTo('permission-rules-diff-plan', 'get_context_usage').at(-1),
    );
    expect(usage.autocompact).toEqual({ enabled: true, threshold: 967000, source: 'model' });
  });

  it('reads the session cost and the limits in percent', () => {
    const answer = answersTo('inspector-queries-hooks-memory', 'get_usage')[0];
    expect(parseUsage(answer)).toEqual({
      costUsd: 0,
      limits: [
        { id: 'five_hour', percent: 13, resetsAt: '2026-11-06T17:30:00.064983+00:00' },
        { id: 'seven_day', percent: 74, resetsAt: '2026-11-11T00:00:00.065004+00:00' },
      ],
    });
  });

  it('skips limit windows the CLI left empty', () => {
    const answer = {
      session: { total_cost_usd: 1 },
      rate_limits: { five_hour: null, seven_day: { utilization: 120, resets_at: null } },
    };
    expect(parseUsage(answer).limits).toEqual([{ id: 'seven_day', percent: 100, resetsAt: null }]);
  });

  it('treats a missing plan as no news', () => {
    const answer = answersTo('inspector-queries-hooks-memory', 'get_plan')[0];
    expect(parsePlan(answer)).toBeNull();
  });

  it('reads the applied model when sources were cut from the recording', () => {
    const answer = answersTo('inspector-queries-hooks-memory', 'get_settings')[0];
    expect(parseSettings(answer)).toMatchObject({ model: 'claude-haiku-5-5', sources: [] });
  });

  it('reads a broken settings file and the sandbox', () => {
    const broken = parseSettings(answersTo('permission-rules-diff-plan', 'get_settings')[0]);
    expect(broken.errors).toEqual([
      {
        file: '/workspace/proj/.claude/settings.local.json',
        message: 'Invalid or malformed JSON',
      },
    ]);
    const sandboxed = parseSettings(answersTo('deny-rule-hook-mcp', 'get_settings')[0]);
    expect(sandboxed.sandbox).toBe(true);
  });

  it('reads configured hooks with their source', () => {
    expect(parseHooks(answersTo('deny-rule-hook-mcp', 'get_hooks_listing')[0])).toEqual([
      {
        event: 'PreToolUse',
        matcher: 'Bash',
        source: 'flags',
        rawSource: 'flagSettings',
        command: 'echo hook-ran >&2; exit 1',
      },
    ]);
  });

  it('reads skills with their source, size and state', () => {
    expect(
      parseSkills({
        skills: [
          { name: 'review', source: 'user', tokens: 120, state: 'on', description: 'Reviews.' },
          { name: 'anthropic-skills:pdf', source: 'claude.ai sync', state: 'off' },
          { name: 'caveman:caveman', source: 'plugin' },
        ],
      }),
    ).toEqual([
      { name: 'review', source: 'user', description: 'Reviews.', tokens: 120, enabled: true },
      { name: 'anthropic-skills:pdf', source: 'synced', enabled: false },
      { name: 'caveman:caveman', source: 'plugin' },
    ]);
  });

  it('reads agents from initialize and nothing else', () => {
    const agents = parseAgents({
      agents: [
        { name: 'Explore', description: 'Fast search.' },
        { name: 'file-counter', description: 'Counts files.', model: 'haiku' },
      ],
      account: { email: 'someone@example.com' },
    });
    expect(agents).toEqual([
      { name: 'Explore', description: 'Fast search.' },
      { name: 'file-counter', description: 'Counts files.', model: 'haiku' },
    ]);
    expect(JSON.stringify(agents)).not.toContain('example.com');
  });

  it('reads the MCP error and the permission rules', () => {
    expect(parseMcpStatus(answersTo('deny-rule-hook-mcp', 'mcp_status')[0])).toEqual([
      {
        name: 'broken',
        status: 'failed',
        error: "ENOENT: no such file or directory, posix_spawn 'stdio'",
      },
    ]);
    expect(
      parsePermissionRules(answersTo('deny-rule-hook-mcp', 'list_permission_rules')[0]),
    ).toEqual([
      { behavior: 'allow', rule: 'Bash(ls:*)', source: 'flagSettings' },
      { behavior: 'deny', rule: 'Bash(rm:*)', source: 'flagSettings' },
    ]);
  });

  it('rejects a changed format instead of showing wrong numbers', () => {
    expect(() => parseContextUsage({ totalTokens: 'many' })).toThrow();
  });
});

describe('parsePlan', () => {
  it('returns the plan text', () => {
    expect(parsePlan({ exists: true, content: '# Plan' })).toBe('# Plan');
  });
});

describe('resolveModelSource', () => {
  const sources = [
    { source: 'userSettings', settings: { model: 'sonnet' } },
    { source: 'projectSettings', settings: { model: 'haiku' } },
  ];

  it('prefers the session choice, then the environment', () => {
    expect(resolveModelSource('opus', { ANTHROPIC_MODEL: 'x' }, sources)).toBe('session');
    expect(resolveModelSource(null, { ANTHROPIC_MODEL: 'x' }, sources)).toBe('environment');
  });

  it('takes the strongest settings file that names a model', () => {
    expect(resolveModelSource(null, {}, sources)).toBe('project');
    expect(resolveModelSource(null, {}, sources.slice(0, 1))).toBe('global');
    expect(
      resolveModelSource(null, {}, [{ source: 'policySettings', settings: { model: 'a' } }]),
    ).toBe('managed');
  });

  it('falls back to the default', () => {
    expect(resolveModelSource(null, {}, [{ source: 'userSettings', settings: {} }])).toBe(
      'default',
    );
  });
});

describe('observedModelSource', () => {
  it('keeps the source while the configured model answers', () => {
    expect(observedModelSource('claude-haiku-5-5', 'claude-haiku-5-5', 'project')).toBe('project');
    expect(observedModelSource('claude-opus-5-5', 'claude-opus-5-5[1m]', 'global')).toBe('global');
  });

  it('reports a model the user did not configure', () => {
    expect(observedModelSource('claude-sonnet-5-5', 'claude-haiku-5-5', 'environment')).toBe(
      'automatic',
    );
  });
});

describe('createRefresher', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('merges a burst of requests into one run', async () => {
    const run = vi.fn(() => Promise.resolve());
    const refresher = createRefresher(run, 1000);
    refresher.request();
    refresher.request();
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('repeats after a run when a request came in during it', async () => {
    let finish = () => {};
    const run = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    const refresher = createRefresher(run, 1000);
    refresher.request();
    await vi.advanceTimersByTimeAsync(1000);
    refresher.request();
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(1);

    finish();
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it('stops after cancel', async () => {
    const run = vi.fn(() => Promise.resolve());
    const refresher = createRefresher(run, 1000);
    refresher.request();
    refresher.cancel();
    refresher.request();
    await vi.advanceTimersByTimeAsync(5000);
    expect(run).not.toHaveBeenCalled();
  });
});
