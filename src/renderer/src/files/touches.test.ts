import { describe, expect, it } from 'vitest';
import type { TranscriptItem } from '../../../shared/agent/transcript';
import { indexTouches, toProjectPath, touchedFiles } from './touches';

const tool = (name: string, input: unknown, children?: TranscriptItem[]): TranscriptItem =>
  ({
    kind: 'tool',
    id: name,
    name,
    input,
    output: null,
    isError: false,
    children,
  }) as TranscriptItem;

describe('files a session wrote', () => {
  it('takes writing tools, subagent calls included, inside the project only', () => {
    const items = [
      tool('Read', { file_path: '/p/read.ts' }),
      tool('Edit', { file_path: '/p/src/a.ts' }),
      tool('Write', { file_path: '/p/src/a.ts' }),
      tool('Write', { file_path: '/elsewhere/b.ts' }),
      tool('Agent', {}, [tool('NotebookEdit', { notebook_path: '/p/n.ipynb' })]),
    ];
    expect(touchedFiles('/p', items)).toEqual(['src/a.ts', 'n.ipynb']);
  });

  it('understands Windows paths', () => {
    expect(toProjectPath('C:\\p', 'C:\\p\\src\\a.ts')).toBe('src/a.ts');
    expect(toProjectPath('/p', '/pp/a.ts')).toBeNull();
  });

  it('warns on a file two sessions wrote, up through its folders', () => {
    const touches = indexTouches([
      { id: 's1', files: ['src/deep/a.ts', 'b.ts'] },
      { id: 's2', files: ['src/deep/a.ts'] },
    ]);
    expect(touches.files.get('src/deep/a.ts')).toEqual(['s1', 's2']);
    expect([...touches.overlapFolders]).toEqual(['src', 'src/deep']);
  });
});
