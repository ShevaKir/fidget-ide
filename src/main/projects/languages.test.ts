import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { languageOf } from './language-table';
import { counted, languageStats, requestLanguageStats } from './languages';

let root: string;

function write(file: string, bytes: number): void {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), 'x'.repeat(bytes));
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(path.join(tmpdir(), 'fidget-languages-')));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('language table', () => {
  it('knows code and markup by extension or name, not data or prose', () => {
    expect(languageOf('App.tsx')?.name).toBe('TypeScript');
    expect(languageOf('main.CS')?.name).toBe('C#');
    expect(languageOf('Dockerfile')?.name).toBe('Dockerfile');
    expect(languageOf('kernel.cu')?.name).toBe('CUDA');
    expect(languageOf('player.gd')?.name).toBe('GDScript');
    expect(languageOf('Index.cshtml')?.name).toBe('HTML+Razor');
    expect(languageOf('BUILD.bazel')?.name).toBe('Starlark');
    expect(languageOf('solver.f90')?.name).toBe('Fortran');
    expect(languageOf('script.pl')?.name).toBe('Perl');
    expect(languageOf('package.json')).toBeNull();
    expect(languageOf('README.md')).toBeNull();
    expect(languageOf('.bashrc')).toBeNull();
  });

  it('skips vendored, generated and documentation paths', () => {
    expect(counted('src/app.ts')).toBe(true);
    expect(counted('node_modules/x/index.js')).toBe(false);
    expect(counted('web/dist/app.js')).toBe(false);
    expect(counted('docs/example.py')).toBe(false);
    expect(counted('public/jquery.min.js')).toBe(false);
  });
});

describe('counting', () => {
  it('counts bytes per language in a folder without git, skipping node_modules', async () => {
    write('src/a.ts', 300);
    write('src/b.ts', 300);
    write('styles/site.css', 400);
    write('node_modules/dep/index.js', 10_000);
    write('notes.md', 5000);
    const stats = await languageStats(root);
    expect(stats).toEqual({
      totalBytes: 1000,
      languages: [
        { name: 'TypeScript', color: '#3178c6', bytes: 600, files: 2 },
        { name: 'CSS', color: '#663399', bytes: 400, files: 1 },
      ],
    });
  });

  it('follows .gitignore in a repository and counts untracked files', async () => {
    execFileSync('git', ['init', '-q'], { cwd: root });
    writeFileSync(path.join(root, '.gitignore'), 'generated/\n');
    write('main.py', 100);
    write('generated/big.py', 9000);
    write('tool.go', 50);
    const stats = await languageStats(root);
    expect(stats.languages.map((item) => [item.name, item.bytes])).toEqual([
      ['Python', 100],
      ['Go', 50],
    ]);
  });

  it('shares one count between requests made while it runs', async () => {
    write('a.rs', 10);
    const [first, second] = await Promise.all([
      requestLanguageStats(root),
      requestLanguageStats(root),
    ]);
    expect(first.totalBytes).toBe(10);
    expect(second.totalBytes).toBe(10);
  });
});
