import { execa } from 'execa';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { listProjectFiles } from './files';

const roots: string[] = [];
afterAll(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

function project(): string {
  const root = mkdtempSync(path.join(tmpdir(), 'fidget-files-'));
  roots.push(root);
  mkdirSync(path.join(root, 'src'));
  mkdirSync(path.join(root, 'node_modules/pkg'), { recursive: true });
  writeFileSync(path.join(root, 'src/a.ts'), '');
  writeFileSync(path.join(root, 'node_modules/pkg/b.js'), '');
  return root;
}

describe('listProjectFiles', () => {
  it('skips common build folders outside git', async () => {
    expect(await listProjectFiles(project())).toEqual(['src/a.ts']);
  });

  it('follows .gitignore inside a repository', async () => {
    const root = project();
    writeFileSync(path.join(root, '.gitignore'), 'node_modules\nsecret.txt\n');
    writeFileSync(path.join(root, 'secret.txt'), '');
    await execa('git', ['init', '-q'], { cwd: root });
    expect((await listProjectFiles(root)).sort()).toEqual(['.gitignore', 'src/a.ts']);
  });
});
