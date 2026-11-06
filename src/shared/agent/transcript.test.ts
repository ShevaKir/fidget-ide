import { describe, expect, it } from 'vitest';
import { addUserMessage, applyAgentEvent, emptyTranscript } from './transcript';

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
