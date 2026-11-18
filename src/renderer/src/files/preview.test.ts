import { describe, expect, it } from 'vitest';
import {
  formatJson,
  hasSource,
  hasSourceSwitch,
  parseTable,
  previewKind,
  resolveRelative,
} from './preview';

describe('preview kinds', () => {
  it('picks a preview by extension', () => {
    expect(previewKind('docs/README.md')).toBe('markdown');
    expect(previewKind('a/logo.SVG')).toBe('image');
    expect(previewKind('data.tsv')).toBe('table');
    expect(previewKind('src/main.ts')).toBeNull();
    expect(previewKind('.md')).toBeNull();
    expect(hasSource('logo.png')).toBe(false);
    expect(hasSource('logo.svg')).toBe(true);
    expect(hasSource('box.stl')).toBe(false);
    expect(hasSource('box.scad')).toBe(true);
    expect(hasSourceSwitch('box.scad')).toBe(false);
    expect(hasSourceSwitch('README.md')).toBe(true);
  });
});

describe('parseTable', () => {
  it('handles quotes, delimiters and line breaks inside fields', () => {
    const text = 'name,note\r\n"Smith, J","said ""hi""\nthen left"\nlast,\n';
    expect(parseTable(text, ',', 100)).toEqual([
      ['name', 'note'],
      ['Smith, J', 'said "hi"\nthen left'],
      ['last', ''],
    ]);
  });

  it('reads TSV, a last line without a break, and stops at the limit', () => {
    expect(parseTable('a\tb\n1\t2', '\t', 100)).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(parseTable('1\n2\n3\n', ',', 2)).toEqual([['1'], ['2']]);
  });
});

describe('formatJson', () => {
  it('indents valid JSON and leaves broken JSON alone', () => {
    expect(formatJson('{"a":[1,2]}')).toBe('{\n  "a": [\n    1,\n    2\n  ]\n}');
    expect(formatJson('{"a":')).toBeNull();
  });
});

describe('resolveRelative', () => {
  it('resolves paths from the Markdown file and refuses the rest', () => {
    expect(resolveRelative('docs/guide/a.md', 'img/x.png')).toBe('docs/guide/img/x.png');
    expect(resolveRelative('docs/a.md', '../README.md#top')).toBe('README.md');
    expect(resolveRelative('docs/a.md', '/src/My%20File.ts')).toBe('src/My File.ts');
    expect(resolveRelative('a.md', '../../etc/passwd')).toBeNull();
    expect(resolveRelative('a.md', 'https://example.com')).toBeNull();
    expect(resolveRelative('a.md', '#section')).toBeNull();
  });
});
