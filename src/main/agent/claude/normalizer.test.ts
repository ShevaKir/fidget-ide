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
    expect(transcript.items).toHaveLength(1);
    expect(transcript.items[0]?.text.toLowerCase()).toContain('pong');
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
    expect(transcript.items.at(-1)?.text).toBe('alive');
  });

  it('maps an interrupted turn to an error outcome', () => {
    const events = eventsFrom('always-allow-interrupt-control');
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'turn_finished', outcome: 'error' }),
    );
  });

  it('ignores unknown messages', () => {
    const normalizer = new ClaudeNormalizer();
    expect(normalizer.normalize({ type: 'something_new' })).toEqual([]);
    expect(normalizer.normalize(null)).toEqual([]);
  });
});
