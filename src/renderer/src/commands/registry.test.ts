import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { CommandRegistry } from './registry';

function createRegistry() {
  const registry = new CommandRegistry();
  const run = vi.fn();
  registry.register({ id: 'demo', params: z.object({ id: z.string() }), run });
  return { registry, run };
}

describe('CommandRegistry', () => {
  it('runs a command with parsed params', () => {
    const { registry, run } = createRegistry();
    registry.execute('demo', { id: 'files' });
    expect(run).toHaveBeenCalledWith({ id: 'files' }, { kind: 'user' });
  });

  it('rejects invalid params', () => {
    const { registry, run } = createRegistry();
    expect(() => registry.execute('demo', { id: 1 })).toThrow();
    expect(run).not.toHaveBeenCalled();
  });

  it('rejects unknown and duplicate commands', () => {
    const { registry, run } = createRegistry();
    expect(() => registry.execute('missing')).toThrow('Unknown command');
    expect(() => registry.register({ id: 'demo', params: z.undefined(), run })).toThrow(
      'Duplicate',
    );
  });

  it('blocks sessions unless the command allows them', () => {
    const { registry, run } = createRegistry();
    const source = { kind: 'session', sessionId: 's1' } as const;
    expect(() => registry.execute('demo', { id: 'files' }, source)).toThrow('not available');

    registry.register({ id: 'open', params: z.undefined(), agentAllowed: true, run });
    registry.execute('open', undefined, source);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
