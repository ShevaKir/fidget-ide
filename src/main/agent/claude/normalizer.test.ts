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
  it('streams a simple reply', () => {
    const events = eventsFrom('simple-partial');
    expect(events[0]).toMatchObject({ type: 'session_started' });
    expect(events.some((event) => event.type === 'assistant_delta')).toBe(true);
    expect(events.at(-1)).toEqual({ type: 'turn_finished', outcome: 'success' });

    const transcript = events.reduce(applyAgentEvent, emptyTranscript);
    expect(transcript.status).toBe('done');
    expect(transcript.items.at(-1)).toMatchObject({ text: expect.stringMatching(/pong/i) });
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

  it('ignores unknown messages', () => {
    const normalizer = new ClaudeNormalizer();
    expect(normalizer.normalize({ type: 'something_new' })).toEqual([]);
    expect(normalizer.normalize(null)).toEqual([]);
  });
});
