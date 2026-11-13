import { describe, expect, it } from 'vitest';
import { mentionSuggestions, shortDescription, sortAgents } from './agents';

describe('shortDescription', () => {
  it('keeps the first sentence', () => {
    expect(shortDescription('Counts files. Use when asked.')).toBe('Counts files.');
    expect(shortDescription('No period here')).toBe('No period here');
    expect(shortDescription(undefined)).toBeUndefined();
  });

  it('cuts a long sentence', () => {
    const text = `${'word '.repeat(40)}end.`;
    const short = shortDescription(text) ?? '';
    expect(short.length).toBeLessThanOrEqual(90);
    expect(short.endsWith('…')).toBe(true);
  });
});

describe('mentionSuggestions', () => {
  const agents = [
    { name: 'Explore', source: 'builtin' as const },
    { name: 'Plan', source: 'builtin' as const },
    { name: 'general-purpose', source: 'builtin' as const },
    { name: 'file-counter', source: 'project' as const },
    { name: 'caveman:builder', source: 'plugin' as const },
  ];
  const files = ['src/main.ts', 'src/file.ts', 'README.md', 'a.txt', 'b.txt', 'c.txt', 'd.txt'];

  it('shows a few agents, own first, and still files on an empty query', () => {
    const result = mentionSuggestions(agents, files, '');
    expect(result.agents.map((agent) => agent.name)).toEqual([
      'file-counter',
      'caveman:builder',
      'Explore',
    ]);
    expect(result.files).toHaveLength(5);
  });

  it('narrows both by name and understands a typed agent- prefix', () => {
    expect(mentionSuggestions(agents, files, 'file').agents.map((a) => a.name)).toEqual([
      'file-counter',
    ]);
    expect(mentionSuggestions(agents, files, 'file').files).toEqual(['src/file.ts']);
    expect(mentionSuggestions(agents, files, 'agent-Exp').agents.map((a) => a.name)).toEqual([
      'Explore',
    ]);
    expect(mentionSuggestions(agents, files, 'src/').agents).toEqual([]);
  });

  it('sorts own agents before plugins and built-ins', () => {
    expect(sortAgents(agents).map((agent) => agent.name)[0]).toBe('file-counter');
  });
});
