import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { locateAgents, locateSkills } from './agent-files';

let root: string;
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('locateAgents', () => {
  it('finds project and user agents by their frontmatter name', async () => {
    root = mkdtempSync(path.join(tmpdir(), 'fidget-agents-'));
    const cwd = path.join(root, 'proj');
    const config = path.join(root, 'config');
    mkdirSync(path.join(cwd, '.claude', 'agents'), { recursive: true });
    mkdirSync(path.join(config, 'agents'), { recursive: true });
    const projectFile = path.join(cwd, '.claude', 'agents', 'counter.md');
    writeFileSync(projectFile, '---\nname: file-counter\ndescription: x\n---\nbody\n');
    const userFile = path.join(config, 'agents', 'reviewer.md');
    writeFileSync(userFile, 'no frontmatter\n');

    const agents = await locateAgents(
      [
        { name: 'file-counter' },
        { name: 'reviewer' },
        { name: 'caveman:builder' },
        { name: 'Explore' },
      ],
      cwd,
      { CLAUDE_CONFIG_DIR: config },
    );
    expect(agents).toEqual([
      { name: 'file-counter', source: 'project', file: projectFile },
      { name: 'reviewer', source: 'user', file: userFile },
      { name: 'caveman:builder', source: 'plugin' },
      { name: 'Explore', source: 'builtin' },
    ]);
  });
});

describe('locateSkills', () => {
  it('finds SKILL.md in the project and config folders', async () => {
    root = mkdtempSync(path.join(tmpdir(), 'fidget-skills-'));
    const cwd = path.join(root, 'proj');
    const config = path.join(root, 'config');
    const projectFile = path.join(cwd, '.claude', 'skills', 'review', 'SKILL.md');
    const userFile = path.join(config, 'skills', 'notes', 'SKILL.md');
    mkdirSync(path.dirname(projectFile), { recursive: true });
    mkdirSync(path.dirname(userFile), { recursive: true });
    writeFileSync(projectFile, '---\nname: review\ndescription: x\n---\n');
    writeFileSync(userFile, 'no frontmatter\n');

    const skills = await locateSkills(
      [{ name: 'review' }, { name: 'notes', source: 'user' }, { name: 'pdf', source: 'synced' }],
      cwd,
      { CLAUDE_CONFIG_DIR: config },
    );
    expect(skills).toEqual([
      { name: 'review', source: 'project', file: projectFile },
      { name: 'notes', source: 'user', file: userFile },
      { name: 'pdf', source: 'synced' },
    ]);
  });
});
