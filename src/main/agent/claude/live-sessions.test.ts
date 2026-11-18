import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listLiveSessions } from './live-sessions';

const isWindows = process.platform === 'win32';

describe('listLiveSessions', () => {
  let root: string;
  let sessions: string;
  let project: string;
  let child: ChildProcess;
  let pid: number;

  beforeAll(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'fidget-live-')));
    sessions = path.join(root, 'sessions');
    project = path.join(root, 'project');
    mkdirSync(sessions);
    mkdirSync(project);
    child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']);
    pid = child.pid ?? 0;
  });

  afterAll(() => {
    child.kill();
    rmSync(root, { recursive: true, force: true });
  });

  function write(name: string, data: unknown) {
    writeFileSync(path.join(sessions, name), JSON.stringify(data));
  }

  function clear() {
    rmSync(sessions, { recursive: true, force: true });
    mkdirSync(sessions);
  }

  it('lists a live process in the project folder with its status', async () => {
    clear();
    write(`${pid}.json`, { pid, sessionId: 's1', cwd: project, status: 'busy', kind: 'x' });
    write('1.json', { pid, sessionId: 's2', cwd: path.join(root, 'other') });

    expect(await listLiveSessions(project, sessions)).toEqual([{ sessionId: 's1', busy: true }]);
  });

  it('skips a file left behind by a process that is gone', async () => {
    clear();
    const gone = spawn(process.execPath, ['-e', '']);
    const gonePid = gone.pid ?? 0;
    await new Promise((resolve) => gone.on('exit', resolve));
    write(`${gonePid}.json`, { pid: gonePid, sessionId: 's1', cwd: project, status: 'idle' });

    expect(await listLiveSessions(project, sessions)).toEqual([]);
  });

  it('ignores broken files, `.key` files and a missing folder', async () => {
    clear();
    writeFileSync(path.join(sessions, '5.json'), '{"pid":');
    writeFileSync(path.join(sessions, '5.abc.key'), 'secret');
    write('6.json', { sessionId: 's1', cwd: project });

    expect(await listLiveSessions(project, sessions)).toEqual([]);
    expect(await listLiveSessions(project, path.join(root, 'missing'))).toEqual([]);
  });

  it('matches a project opened through a symlink', async () => {
    clear();
    const link = path.join(root, 'link');
    symlinkSync(project, link);
    write(`${pid}.json`, { pid, sessionId: 's1', cwd: project, status: 'idle' });

    expect(await listLiveSessions(link, sessions)).toEqual([{ sessionId: 's1', busy: false }]);
  });

  it.skipIf(isWindows)('tells a reused pid apart by its start time', async () => {
    clear();
    const start = execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], {
      env: { ...process.env, TZ: 'UTC', LC_ALL: 'C' },
      encoding: 'utf8',
    }).trim();
    write(`${pid}.json`, { pid, sessionId: 'same', cwd: project, procStart: start });
    write('2.json', {
      pid,
      sessionId: 'reused',
      cwd: project,
      procStart: 'Mon Jan  1 00:00:00 2001',
    });

    expect(await listLiveSessions(project, sessions)).toEqual([{ sessionId: 'same', busy: false }]);
  });
});
