import { describe, expect, it } from 'vitest';
import { requestPreview, usefulDescription } from './requestPreview';

describe('requestPreview', () => {
  it('shows the content of a new file', () => {
    expect(requestPreview('Write', { file_path: 'a', content: 'hi' })).toEqual({
      kind: 'text',
      text: 'hi',
    });
  });

  it('shows both sides of an edit', () => {
    expect(requestPreview('Edit', { old_string: 'a', new_string: 'b' })).toEqual({
      kind: 'diff',
      removed: 'a',
      added: 'b',
    });
  });

  it('adds nothing for other tools and odd input', () => {
    expect(requestPreview('Bash', { command: 'ls' })).toBeNull();
    expect(requestPreview('Write', null)).toEqual({ kind: 'text', text: '' });
  });
});

describe('usefulDescription', () => {
  it('drops a description that repeats the target', () => {
    expect(usefulDescription('test-file.txt', '/a/test-file.txt')).toBeNull();
    expect(usefulDescription(undefined, '/a')).toBeNull();
  });

  it('keeps a real description', () => {
    expect(usefulDescription('Create directory', 'mkdir x')).toBe('Create directory');
  });
});
