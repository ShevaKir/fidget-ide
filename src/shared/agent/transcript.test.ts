import { describe, expect, it } from 'vitest';
import type { AgentEvent, RemoteControl } from './events';
import {
  addUserMessage,
  applyAgentEvent,
  emptyTranscript,
  mergeAgents,
  resolveRequest,
  waitingToolIds,
} from './transcript';

const running = addUserMessage(emptyTranscript, 'u1', 'hi');

describe('tools', () => {
  it('attaches a result to its call', () => {
    const called = applyAgentEvent(running, {
      type: 'tool_call',
      toolUseId: 't1',
      name: 'Read',
      input: { file_path: 'a.ts' },
    });
    const done = applyAgentEvent(called, {
      type: 'tool_result',
      toolUseId: 't1',
      output: 'text',
      isError: true,
    });
    expect(done.items.at(-1)).toMatchObject({ kind: 'tool', output: 'text', isError: true });
  });

  it('ignores a result without a call', () => {
    const event = { type: 'tool_result', toolUseId: 'x', output: '', isError: false } as const;
    expect(applyAgentEvent(running, event)).toBe(running);
  });
});

describe('status', () => {
  const finished = { type: 'turn_finished', outcome: 'success' } as const;

  it('is done when the turn ends', () => {
    const state = applyAgentEvent(running, finished);
    expect(state).toMatchObject({ status: 'done', turnActive: false });
  });

  it('stays running until background tasks finish', () => {
    let state = applyAgentEvent(running, { type: 'tasks_changed', count: 1 });
    state = applyAgentEvent(state, finished);
    expect(state).toMatchObject({ status: 'running', turnActive: false });
    state = applyAgentEvent(state, { type: 'tasks_changed', count: 0 });
    expect(state.status).toBe('done');
  });

  it('marks an interrupted turn without an error', () => {
    const state = applyAgentEvent(running, { type: 'turn_finished', outcome: 'interrupted' });
    expect(state.status).toBe('done');
    expect(state.items.at(-1)?.kind).toBe('stopped');
  });

  it('keeps the error status', () => {
    const state = applyAgentEvent(running, {
      type: 'turn_finished',
      outcome: 'error',
      message: 'boom',
    });
    expect(state).toMatchObject({ status: 'error', turnActive: false });
    expect(state.items.at(-1)).toMatchObject({ kind: 'error', text: 'boom' });
  });
});

describe('requests', () => {
  const asked: AgentEvent = {
    type: 'permission_request',
    request: { requestId: 'r1', tool: 'Bash', input: {}, canAlwaysAllow: true },
  };
  const waiting = applyAgentEvent(running, asked);

  it('waits for the user', () => {
    expect(waiting.status).toBe('waiting');
    expect(waiting.items.at(-1)).toMatchObject({ kind: 'permission', state: 'pending' });
  });

  it('returns to running after an answer', () => {
    const state = resolveRequest(waiting, 'r1', { kind: 'allow' });
    expect(state.status).toBe('running');
    expect(state.items.at(-1)).toMatchObject({ state: 'allowed' });
  });

  it('keeps waiting while another request is open', () => {
    const second: AgentEvent = {
      type: 'question_request',
      requestId: 'r2',
      questions: [],
    };
    const state = resolveRequest(applyAgentEvent(waiting, second), 'r1', { kind: 'allow' });
    expect(state.status).toBe('waiting');
  });

  it('cancels a request when the CLI withdraws it', () => {
    const state = applyAgentEvent(waiting, { type: 'request_cancelled', requestId: 'r1' });
    expect(state.items.at(-1)).toMatchObject({ state: 'cancelled' });
  });

  it('cancels open requests when the turn ends', () => {
    const state = applyAgentEvent(waiting, { type: 'turn_finished', outcome: 'interrupted' });
    expect(state.items.find((item) => item.kind === 'permission')).toMatchObject({
      state: 'cancelled',
    });
  });

  it('finds tool calls that wait for an answer', () => {
    const linked = applyAgentEvent(running, {
      type: 'permission_request',
      request: { requestId: 'r1', toolUseId: 't1', tool: 'Bash', input: {}, canAlwaysAllow: false },
    });
    expect(waitingToolIds(linked.items)).toEqual(new Set(['t1']));
    expect(waitingToolIds(resolveRequest(linked, 'r1', { kind: 'allow' }).items).size).toBe(0);
  });

  it('does not change a request twice', () => {
    const answered = resolveRequest(waiting, 'r1', { kind: 'deny', message: 'no' });
    const state = applyAgentEvent(answered, { type: 'request_cancelled', requestId: 'r1' });
    expect(state.items.at(-1)).toMatchObject({ state: 'denied' });
  });
});

describe('memory', () => {
  const entry = {
    id: 'a.md',
    path: '/m/a.md',
    title: 'a',
    description: 'Use tabs',
    body: 'Use tabs.',
    type: 'project',
    updatedAt: 1,
  };

  it('keeps the card while the entry exists and drops it once deleted', () => {
    const saved = applyAgentEvent(emptyTranscript, { type: 'memory_saved', entry });
    const listed = applyAgentEvent(saved, { type: 'memory_changed', entries: [entry] });
    expect(listed.savedMemory).toEqual(entry);
    const emptied = applyAgentEvent(listed, { type: 'memory_changed', entries: [] });
    expect(emptied.savedMemory).toBeNull();
    expect(emptied.memory).toEqual([]);
  });
});

describe('mergeAgents', () => {
  it('keeps descriptions when init lists names only', () => {
    const old = [{ name: 'Explore', description: 'Fast search.' }];
    expect(mergeAgents(old, [{ name: 'Explore' }, { name: 'Plan' }])).toEqual([
      { name: 'Explore', description: 'Fast search.' },
      { name: 'Plan' },
    ]);
  });
});

describe('Remote Control', () => {
  const remote = (value: RemoteControl): AgentEvent => ({ type: 'remote_control', remote: value });
  const run = (...events: AgentEvent[]) => events.reduce(applyAgentEvent, emptyTranscript).remote;
  const url = 'https://claude.ai/code/session_1';

  it('keeps the link and ends connected, whichever comes first', () => {
    expect(
      run(
        remote({ status: 'connecting' }),
        remote({ status: 'connecting', url }),
        remote({ status: 'connected' }),
      ),
    ).toEqual({ status: 'connected', url });
    expect(
      run(
        remote({ status: 'connecting' }),
        remote({ status: 'connected' }),
        remote({ status: 'connecting', url }),
      ),
    ).toEqual({ status: 'connected', url });
  });

  it('forgets the link when it goes off or fails', () => {
    expect(run(remote({ status: 'connecting', url }), remote({ status: 'off' }))).toEqual({
      status: 'off',
    });
    expect(
      run(
        remote({ status: 'connecting', url }),
        remote({ status: 'off' }),
        remote({ status: 'connecting' }),
      ),
    ).toEqual({ status: 'connecting' });
    expect(run(remote({ status: 'failed', error: 'remote_control_auth' }))).toEqual({
      status: 'failed',
      error: 'remote_control_auth',
    });
  });
});

describe('item ids', () => {
  const ids = (state: typeof running) => state.items.map((item) => item.id);

  it('differ for thinking blocks of one message', () => {
    const thinking: AgentEvent = { type: 'thinking', messageId: 'm1', text: '' };
    const state = [thinking, thinking, thinking].reduce(applyAgentEvent, running);
    expect(ids(state)).toEqual(['u1', 'thinking-m1', 'thinking-m1-2', 'thinking-m1-3']);
  });

  it('differ for errors after a failed compaction shortened the list', () => {
    const error: AgentEvent = { type: 'error', message: 'boom' };
    const compacting = addUserMessage(emptyTranscript, 'u1', '/compact');
    const state = [error, error].reduce(applyAgentEvent, compacting);
    expect(new Set(ids(state)).size).toBe(state.items.length);
  });
});

describe('artifacts', () => {
  const saved = (toolUseId: string, version: number): AgentEvent => ({
    type: 'artifact_saved',
    toolUseId,
    artifact: {
      url: 'https://claude.ai/artifact/a',
      title: 'Report',
      updated: version > 1,
      version,
      private: version === 1,
    },
  });
  const cards = (state: typeof running) => state.items.filter((item) => item.kind === 'artifact');

  it('keep one card per turn, at the end, with the latest version', () => {
    const text: AgentEvent = { type: 'assistant_text', messageId: 'm1', text: 'Better now' };
    const state = [saved('t1', 1), text, saved('t2', 2)].reduce(applyAgentEvent, running);
    expect(cards(state)).toMatchObject([{ id: 'artifact-t1', version: 2, updated: false }]);
    expect(state.items.at(-1)?.kind).toBe('artifact');
  });

  it('get a new card in the next turn', () => {
    const first = applyAgentEvent(running, saved('t1', 1));
    const state = applyAgentEvent(addUserMessage(first, 'u2', 'again'), saved('t2', 2));
    expect(cards(state)).toMatchObject([{ version: 1 }, { version: 2, updated: true }]);
  });
});
