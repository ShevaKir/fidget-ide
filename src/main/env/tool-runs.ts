import { clipboard, shell, type WebContents } from 'electron';
import { homedir } from 'node:os';
import type { ToolId, ToolRun, ToolRunKind } from '../../shared/environment';
import { IpcChannel } from '../../shared/ipc';
import type { TerminalSize } from '../../shared/terminal';
import { currentInstall, refreshClaudeEverywhere, updateLaunch } from '../agent/claude-update';
import { closeTerminal, openTerminal, writeTerminal } from '../terminal/terminals';
import { toolProgram } from './environment';
import { RunOutput } from './run-output';

/**
 * Installs, sign-ins and updates (D-149): each runs in a terminal the window keeps folded in
 * the details of a card, while main reads its output and tells the card how it goes. Main
 * picks every program; the window only names the tool and what to do with it.
 */

/** No output for this long turns an unfinished line into a question. */
const IDLE_MS = 2500;

interface Run {
  state: ToolRun;
  contents: WebContents;
  output: RunOutput;
  idle?: ReturnType<typeof setTimeout>;
}

const runs = new Map<string, Run>();

function publish(run: Run): void {
  if (!run.contents.isDestroyed()) run.contents.send(IpcChannel.ToolRunChanged, run.state);
}

function update(run: Run, idle: boolean): void {
  if (run.state.phase !== 'running' && run.state.phase !== 'waiting') return;
  const wait = run.output.wait(idle);
  run.state = {
    ...run.state,
    phase: wait ? 'waiting' : 'running',
    wait,
    lastLine: run.output.lastLine,
    deviceCode: run.output.deviceCode,
    url: run.output.url,
  };
  publish(run);
}

async function programOf(
  tool: ToolId,
  kind: ToolRunKind,
): Promise<{ file: string; args: string[]; command: string }> {
  if (kind !== 'update') return toolProgram(tool, kind);
  if (tool !== 'claude') throw new Error('Only Claude Code updates from here');
  const found = await currentInstall();
  if (!found) throw new Error('Claude Code is not installed');
  const launch = await updateLaunch();
  if (launch) {
    return {
      file: launch.file,
      args: launch.args,
      command: [launch.name, ...launch.args].join(' '),
    };
  }
  return { file: found.path, args: ['update'], command: 'claude update' };
}

/** The work runs in the home folder: it does not depend on a project and works from Launcher. */
export async function startToolRun(
  contents: WebContents,
  tool: ToolId,
  kind: ToolRunKind,
  size: TerminalSize,
): Promise<ToolRun> {
  const program = await programOf(tool, kind);
  const run: Run = {
    contents,
    output: new RunOutput(kind === 'signIn'),
    state: {
      id: '',
      tool,
      kind,
      command: program.command,
      phase: 'running',
      wait: null,
      lastLine: '',
      deviceCode: null,
      url: null,
      exitCode: null,
    },
  };
  const id = openTerminal(contents, {
    cwd: homedir(),
    cols: size.cols,
    rows: size.rows,
    program: { file: program.file, args: program.args },
    onData: (data) => {
      run.output.push(data);
      clearTimeout(run.idle);
      run.idle = setTimeout(() => update(run, true), IDLE_MS);
      update(run, false);
    },
    onExit: (code) => {
      clearTimeout(run.idle);
      runs.delete(id);
      if (run.state.phase !== 'stopped') {
        run.state = {
          ...run.state,
          phase: code === 0 ? 'done' : 'failed',
          wait: null,
          lastLine: run.output.lastLine,
          exitCode: code,
        };
        publish(run);
      }
      if (!contents.isDestroyed()) contents.send(IpcChannel.EnvironmentChanged);
      if (tool === 'claude') void refreshClaudeEverywhere();
    },
  });
  run.state = { ...run.state, id };
  runs.set(id, run);
  return run.state;
}

function owned(contents: WebContents, id: string): Run | undefined {
  const run = runs.get(id);
  return run?.contents === contents ? run : undefined;
}

export function stopToolRun(contents: WebContents, id: string): void {
  const run = owned(contents, id);
  if (!run) return;
  clearTimeout(run.idle);
  run.state = { ...run.state, phase: 'stopped', wait: null };
  publish(run);
  closeTerminal(contents, id);
  runs.delete(id);
  if (!contents.isDestroyed()) contents.send(IpcChannel.EnvironmentChanged);
}

/** "Open GitHub": `gh` opens the browser itself after Enter. */
export function continueToolRun(contents: WebContents, id: string): void {
  const run = owned(contents, id);
  if (run?.state.wait === 'deviceCode') writeTerminal(contents, id, '\r');
}

/** Only a sign-in that showed its page and waits for the code from it takes one. */
export function answerToolRun(contents: WebContents, id: string, code: string): void {
  const run = owned(contents, id);
  if (run?.state.wait === 'browser') writeTerminal(contents, id, `${code}\r`);
}

export function copyToolRunCode(contents: WebContents, id: string): void {
  const code = owned(contents, id)?.state.deviceCode;
  if (code) clipboard.writeText(code);
}

/** The sign-in page the program printed; only https links leave the app. */
export async function openToolRunUrl(contents: WebContents, id: string): Promise<void> {
  const url = owned(contents, id)?.state.url;
  if (url?.startsWith('https://')) await shell.openExternal(url);
}
