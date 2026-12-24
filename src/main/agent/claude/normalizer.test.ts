import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '../../../shared/agent/events';
import { applyAgentEvent, emptyTranscript } from '../../../shared/agent/transcript';
import { ClaudeNormalizer } from './normalizer';

function eventsFrom(fixture: string): AgentEvent[] {
  const url = new URL(`../../../../tests/fixtures/claude/${fixture}.jsonl`, import.meta.url);
  const normalizer = new ClaudeNormalizer();
  return readFileSync(url, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as { dir: string; msg: unknown })
    .filter((line) => line.dir === 'out')
    .flatMap((line) => normalizer.normalize(line.msg));
}

describe('ClaudeNormalizer on recorded sessions', () => {
  it('follows Remote Control from ready to connected', () => {
    const remote = eventsFrom('remote-control').filter((event) => event.type === 'remote_control');
    expect(remote).toEqual([
      { type: 'remote_control', remote: { status: 'connecting' } },
      { type: 'remote_control', remote: { status: 'connected' } },
    ]);
  });

  it('reads artifacts from the built-in tool and from the MCP server alike', () => {
    const events = eventsFrom('artifacts');
    const url = 'https://claude.ai/artifact/SFyCbMECCggkHTksudrVx8';
    const id = 'cc8b8380-60d4-440c-a20c-4d2fadf8e2d5';
    const page = { url, artifactId: id, title: 'Fidget IDE fixture' };
    const file = '/work/project/fixture.html';
    expect(
      events.flatMap((event) => (event.type === 'artifact_saved' ? [event.artifact] : [])),
    ).toEqual([
      { ...page, file, updated: false, version: 1, private: true },
      { ...page, file, updated: true, version: 2, private: false },
    ]);
    expect(events.filter((event) => event.type === 'artifact_deleted')).toEqual([
      { type: 'artifact_deleted', ref: id },
    ]);
    // The list after the deletion is null and says nothing.
    expect(events.filter((event) => event.type === 'artifacts_listed')).toHaveLength(2);

    const requests = events.flatMap((event) =>
      event.type === 'permission_request' ? [event.request] : [],
    );
    expect(requests).toMatchObject([
      { canAlwaysAllow: false, artifact: { action: 'create', file } },
      { canAlwaysAllow: true, artifact: { action: 'update', title: page.title, file } },
      {
        canAlwaysAllow: false,
        dangerous: true,
        artifact: { action: 'delete', title: page.title },
      },
    ]);
    expect(Object.keys(requests[0]?.input as object)).toEqual(['file_path', 'icon']);
  });

  it('streams a simple reply', () => {
    const events = eventsFrom('simple-partial');
    expect(events[0]).toMatchObject({ type: 'session_started' });
    expect(events.some((event) => event.type === 'assistant_delta')).toBe(true);
    expect(events.at(-1)).toEqual({ type: 'turn_finished', outcome: 'success' });

    const transcript = events.reduce(applyAgentEvent, emptyTranscript);
    expect(transcript.status).toBe('done');
    expect(transcript.items.at(-1)).toMatchObject({ text: expect.stringMatching(/pong/i) });
  });

  it('nests the calls of a subagent under the call that started it', () => {
    const transcript = eventsFrom('subagent-ask-user').reduce(applyAgentEvent, emptyTranscript);
    const agent = transcript.items.find((item) => item.kind === 'tool' && item.name === 'Agent');
    expect(agent).toMatchObject({ kind: 'tool', children: [{ name: 'Bash' }] });
    if (agent?.kind !== 'tool') return;
    expect(agent.children?.[0]?.output).not.toBeNull();
    expect(transcript.items.some((item) => item.kind === 'tool' && item.name === 'Bash')).toBe(
      false,
    );
  });

  it('says why each tool call ran or was blocked', () => {
    const decisions = eventsFrom('deny-rule-hook-mcp').flatMap((event) =>
      event.type === 'permission_decision' ? [event.decision] : [],
    );
    expect(
      decisions.map(({ tool, input, allowed, reason }) => ({
        tool,
        command: (input as { command: string }).command,
        allowed,
        reason,
      })),
    ).toEqual([
      { tool: 'Bash', command: 'ls', allowed: true, reason: 'rule' },
      { tool: 'Bash', command: 'cat a.txt', allowed: true, reason: 'rule' },
      { tool: 'Bash', command: 'rm a.txt', allowed: false, reason: 'rule' },
    ]);
  });

  it('reports a failing hook and a failed MCP server', () => {
    const events = eventsFrom('deny-rule-hook-mcp');
    expect(events).toContainEqual({
      type: 'mcp_changed',
      servers: [{ name: 'broken', status: 'failed' }],
    });
    const transcript = events.reduce(applyAgentEvent, emptyTranscript);
    expect(transcript.hookRuns).toHaveLength(3);
    expect(transcript.hookRuns[0]).toMatchObject({
      name: 'PreToolUse:Bash',
      status: 'error',
      exitCode: 1,
      message: 'hook-ran',
    });
  });

  it('marks auto mode decisions and sandbox blocks', () => {
    const decisions = eventsFrom('auto-mode-sandbox').reduce(
      applyAgentEvent,
      emptyTranscript,
    ).decisions;
    expect(decisions).toHaveLength(4);
    expect(decisions.every((item) => item.allowed && item.reason === 'classifier')).toBe(true);
    expect(decisions.filter((item) => item.sandboxBlocked)).toHaveLength(1);
  });

  it('names the user as the reason after a request', () => {
    const normalizer = new ClaudeNormalizer();
    normalizer.normalize({
      type: 'assistant',
      message: { id: 'm', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: {} }] },
    });
    normalizer.normalize({
      type: 'control_request',
      request_id: 'r1',
      request: { subtype: 'can_use_tool', tool_name: 'Bash', input: {}, tool_use_id: 't1' },
    });
    const events = normalizer.normalize({
      type: 'user',
      message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] },
      tool_result_meta: [
        {
          id: 't1',
          permission_decision: { decision: 'accept', source: 'user', reason_type: 'other' },
        },
      ],
    });
    expect(events[0]).toMatchObject({ type: 'permission_decision', decision: { reason: 'user' } });
  });

  it('reads both limit windows from rate_limit_event', () => {
    const limits = eventsFrom('simple-partial').find((event) => event.type === 'rate_limits');
    expect(limits).toEqual({
      type: 'rate_limits',
      windows: [
        { id: 'five_hour', percent: 8, resetsAt: new Date(1793967600 * 1000).toISOString() },
        { id: 'seven_day', percent: 61, resetsAt: new Date(1794355200 * 1000).toISOString() },
      ],
    });
  });

  it('reads one window when the event has no unified windows', () => {
    const events = new ClaudeNormalizer().normalize({
      type: 'rate_limit_event',
      rate_limit_info: { rateLimitType: 'five_hour', utilization: 0.856, resetsAt: null },
    });
    expect(events).toEqual([
      { type: 'rate_limits', windows: [{ id: 'five_hour', percent: 86, resetsAt: null }] },
    ]);
  });

  it('reports one session across several turns', () => {
    const events = eventsFrom('multi-turn-allow');
    const started = events.filter((event) => event.type === 'session_started');
    const finished = events.filter((event) => event.type === 'turn_finished');
    expect(started).toHaveLength(1);
    expect(finished).toHaveLength(6);
  });

  it('keeps full text when deltas are absent', () => {
    const events = eventsFrom('multi-turn-allow');
    const transcript = events.reduce(applyAgentEvent, emptyTranscript);
    expect(transcript.items.at(-1)).toMatchObject({ text: 'alive' });
  });

  it('links tool calls to their results', () => {
    const events = eventsFrom('multi-turn-allow');
    const transcript = events.reduce(applyAgentEvent, emptyTranscript);
    const tool = transcript.items.find((item) => item.kind === 'tool');
    expect(tool).toMatchObject({ name: 'Write', isError: false });
    expect(tool).toMatchObject({ output: expect.stringContaining('File created') });
  });

  it('records thinking even when its text is hidden', () => {
    expect(eventsFrom('multi-turn-allow')).toContainEqual(
      expect.objectContaining({ type: 'thinking', text: '' }),
    );
  });

  it('reads a denied tool as an error result', () => {
    expect(eventsFrom('deny-image-context')).toContainEqual(
      expect.objectContaining({ type: 'tool_result', isError: true }),
    );
  });

  it('counts background tasks', () => {
    const counts = eventsFrom('subagent-ask-user').flatMap((event) =>
      event.type === 'tasks_changed' ? [event.count] : [],
    );
    expect(counts).toEqual([1, 0]);
  });

  describe('a message sent during a turn', () => {
    /** Plays the recording the way the provider does: input messages with priority are sent now. */
    function play(fixture: string) {
      const url = new URL(`../../../../tests/fixtures/claude/${fixture}.jsonl`, import.meta.url);
      const normalizer = new ClaudeNormalizer();
      return readFileSync(url, 'utf8')
        .trim()
        .split('\n')
        .map((line) => JSON.parse(line) as { dir: string; msg: Record<string, unknown> })
        .flatMap(({ dir, msg }) => {
          if (dir === 'out') return normalizer.normalize(msg);
          const content = (msg['message'] as { content: string }).content;
          if (msg['priority']) normalizer.expectReplay(String(msg['uuid']), content);
          return [];
        });
    }
    const order = (events: AgentEvent[]) =>
      events.flatMap((event) =>
        ['user_message', 'tool_result', 'turn_finished'].includes(event.type) ? [event.type] : [],
      );

    it('joins the turn after the current tool call', () => {
      const events = play('send-now-in-turn');
      expect(order(events)).toEqual(['tool_result', 'user_message', 'turn_finished']);
      expect(events).toContainEqual({
        type: 'user_message',
        id: '11111111-2222-4333-8444-555555555555',
        text: 'Also, in your final answer, include the word PINEAPPLE.',
      });
    });

    it('starts the next turn when the current one had no step left', () => {
      const events = play('send-now-after-turn');
      expect(order(events)).toEqual(['turn_finished', 'user_message', 'turn_finished']);
      const transcript = events.reduce(applyAgentEvent, emptyTranscript);
      expect(transcript.items.filter((item) => item.kind === 'user')).toHaveLength(1);
    });
  });

  it('skips subagent output in the main stream', () => {
    const normalizer = new ClaudeNormalizer();
    const message = {
      type: 'assistant',
      parent_tool_use_id: 'toolu_1',
      message: { id: 'm', content: [{ type: 'text', text: 'inner' }] },
    };
    expect(normalizer.normalize(message)).toEqual([]);
  });

  it('tells an interrupt from a failure', () => {
    const result = { type: 'result', is_error: true, subtype: 'error_during_execution' };

    const failed = new ClaudeNormalizer();
    expect(failed.normalize(result)).toEqual([
      { type: 'turn_finished', outcome: 'error', message: 'error_during_execution' },
    ]);

    const stopped = new ClaudeNormalizer();
    stopped.markInterruptRequested();
    expect(stopped.normalize(result)).toEqual([{ type: 'turn_finished', outcome: 'interrupted' }]);
  });

  it('reads a permission request and offers only rules as lasting approval', () => {
    const requests = eventsFrom('always-allow-interrupt-control').filter(
      (event) => event.type === 'permission_request',
    );
    expect(requests[0]).toMatchObject({ request: { tool: 'Bash', canAlwaysAllow: true } });
  });

  it('cannot offer lasting approval without a rule', () => {
    const events = eventsFrom('multi-turn-allow');
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'permission_request',
        request: expect.objectContaining({ tool: 'Write', canAlwaysAllow: false }),
      }),
    );
  });

  it('turns AskUserQuestion into a question', () => {
    const question = eventsFrom('subagent-ask-user').find(
      (event) => event.type === 'question_request',
    );
    expect(question).toMatchObject({ questions: [{ multiSelect: false }] });
  });

  it('reads mode changes and maps default to manual', () => {
    const normalizer = new ClaudeNormalizer();
    const status = { type: 'system', subtype: 'status', permissionMode: 'default' };
    expect(normalizer.normalize(status)).toEqual([{ type: 'mode_changed', mode: 'manual' }]);
  });

  it('withdraws a cancelled request', () => {
    const normalizer = new ClaudeNormalizer();
    const request = {
      type: 'control_request',
      request_id: 'r1',
      request: { subtype: 'can_use_tool', tool_name: 'Bash', input: { command: 'ls' } },
    };
    normalizer.normalize(request);
    expect(normalizer.normalize({ type: 'control_cancel_request', request_id: 'r1' })).toEqual([
      { type: 'request_cancelled', requestId: 'r1' },
    ]);
    expect(normalizer.takePending('r1')).toBeUndefined();
  });

  it('reports the model that actually answered', () => {
    // The recording asked for haiku in plan mode, and sonnet answered.
    expect(eventsFrom('simple-partial')).toContainEqual({
      type: 'model_observed',
      model: 'claude-sonnet-5-5',
    });
  });

  it('links a permission request to its tool call', () => {
    const events = eventsFrom('always-allow-interrupt-control');
    const transcript = events.reduce(applyAgentEvent, emptyTranscript);
    const request = transcript.items.find((item) => item.kind === 'permission');
    const tool = transcript.items.find((item) => item.kind === 'tool');
    expect(request).toMatchObject({ toolUseId: tool?.id });
  });

  it('reads the slash commands', () => {
    const normalizer = new ClaudeNormalizer();
    const init = {
      type: 'system',
      subtype: 'init',
      session_id: 's',
      model: 'm',
      claude_code_version: '1',
      slash_commands: ['review'],
    };
    expect(normalizer.normalize(init)[0]).toMatchObject({ commands: ['review'] });
    expect(
      normalizer.normalize({
        type: 'system',
        subtype: 'commands_changed',
        commands: [{ name: 'compact', description: 'x' }],
      }),
    ).toEqual([{ type: 'commands_changed', commands: ['compact'] }]);
  });

  it.each(['inspector-queries-hooks-memory', 'permission-rules-diff-plan', 'task-tools'])(
    'reads the 0.2.0 recording %s to its final turn',
    (fixture) => {
      const events = eventsFrom(fixture);
      expect(events.filter((event) => event.type === 'turn_finished').length).toBeGreaterThan(0);
      expect(events.some((event) => event.type === 'error')).toBe(false);
    },
  );

  it('ignores unknown messages', () => {
    const normalizer = new ClaudeNormalizer();
    expect(normalizer.normalize({ type: 'something_new' })).toEqual([]);
    expect(normalizer.normalize(null)).toEqual([]);
  });

  it('reports the plan, compaction and cost', () => {
    const events = eventsFrom('permission-rules-diff-plan');
    expect(events.some((event) => event.type === 'plan_changed')).toBe(true);
    expect(events.some((event) => event.type === 'session_cost')).toBe(true);
    const compaction = eventsFrom('inspector-queries-hooks-memory');
    expect(compaction).toContainEqual({ type: 'context_compacted' });
  });

  it('tracks the tasks the agent keeps', () => {
    const transcript = eventsFrom('task-tools').reduce(applyAgentEvent, emptyTranscript);
    expect(transcript.tasks).toEqual([
      { id: '1', subject: 'alpha', status: 'completed' },
      { id: '2', subject: 'beta', status: 'pending' },
    ]);
  });

  it('estimates the context from the stream', () => {
    const normalizer = new ClaudeNormalizer();
    expect(normalizer.contextFromStream()).toBeNull();
    normalizer.normalize({
      type: 'assistant',
      message: { id: 'm', content: [], usage: { input_tokens: 40, output_tokens: 10 } },
    });
    normalizer.normalize({
      type: 'result',
      is_error: false,
      subtype: 'success',
      modelUsage: { model: { contextWindow: 100 } },
    });
    expect(normalizer.contextFromStream()).toEqual({
      usedTokens: 50,
      maxTokens: 100,
      percent: 50,
      categories: [],
    });
  });
});
