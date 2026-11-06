import { describe, expect, it } from 'vitest';
import { summarizeTool } from './toolSummary';

describe('summarizeTool', () => {
  it('shows the command for Bash', () => {
    expect(summarizeTool('Bash', { command: 'npm test' })).toEqual({ target: 'npm test' });
  });

  it('counts written lines', () => {
    expect(summarizeTool('Write', { file_path: 'a.ts', content: 'a\nb' })).toEqual({
      target: 'a.ts',
      added: 2,
    });
  });

  it('counts edited lines', () => {
    const input = { file_path: 'a.ts', old_string: 'a', new_string: 'b\nc' };
    expect(summarizeTool('Edit', input)).toEqual({ target: 'a.ts', added: 2, removed: 1 });
  });

  it('survives unexpected input', () => {
    expect(summarizeTool('Mystery', null)).toEqual({ target: '' });
    expect(summarizeTool('Read', { file_path: 3 })).toEqual({ target: '' });
  });
});
