import { describe, expect, it } from 'vitest';
import {
  emptyTranscript,
  type Transcript,
  type TranscriptItem,
} from '../../../shared/agent/transcript';
import { currentActivity } from './activity';

const user: TranscriptItem = { kind: 'user', id: 'u1', text: 'go' };
const working = (items: TranscriptItem[]): Transcript => ({
  ...emptyTranscript,
  items: [user, ...items],
  status: 'running',
  turnActive: true,
});

describe('currentActivity', () => {
  it('is quiet when the agent is idle', () => {
    expect(currentActivity(emptyTranscript)).toBeNull();
    expect(currentActivity({ ...working([]), turnActive: false, status: 'done' })).toBeNull();
  });

  it('thinks until something arrives, then writes', () => {
    expect(currentActivity(working([]))).toEqual({ kind: 'thinking' });
    expect(currentActivity(working([{ kind: 'assistant', id: 'a', text: 'Hi' }]))).toEqual({
      kind: 'writing',
    });
  });

  it('names the running tool and its target', () => {
    const tool: TranscriptItem = {
      kind: 'tool',
      id: 't',
      name: 'Read',
      input: { file_path: 'src/main/ipc.ts' },
      output: null,
      isError: false,
    };
    expect(currentActivity(working([tool]))).toEqual({
      kind: 'tool',
      verb: 'read',
      tool: 'Read',
      target: 'src/main/ipc.ts',
    });
    expect(currentActivity(working([{ ...tool, output: 'done' }]))).toEqual({ kind: 'thinking' });
    expect(currentActivity(working([{ ...tool, name: 'mcp__x__y' }]))).toMatchObject({
      verb: 'other',
    });
  });

  it('waits for the user before anything else', () => {
    const question: TranscriptItem = { kind: 'question', id: 'q', questions: [], state: 'pending' };
    expect(currentActivity(working([question]))).toEqual({ kind: 'waiting' });
    expect(currentActivity(working([{ ...question, state: 'answered' }]))).toEqual({
      kind: 'thinking',
    });
  });

  it('shows compaction and background tasks', () => {
    expect(currentActivity(working([{ kind: 'compacted', id: 'c', pending: true }]))).toEqual({
      kind: 'compacting',
    });
    const background = { ...working([]), turnActive: false, backgroundTasks: 2 };
    expect(currentActivity(background)).toEqual({ kind: 'background', count: 2 });
  });
});
