import log from 'electron-log/main';
import { execa } from 'execa';
import { createInterface } from 'node:readline';
import treeKill from 'tree-kill';
import { detectClaude } from '../claude-detect';
import type { AgentProvider, SessionHandle, SessionOptions } from '../provider';
import { ClaudeNormalizer } from './normalizer';

const ARGS = [
  '-p',
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--verbose',
  '--include-partial-messages',
  // Read-only until permission requests arrive in stage 0.1.7.
  '--permission-mode',
  'plan',
];

const STDERR_TAIL_LINES = 5;

function startSession(executable: string, { cwd, onEvent }: SessionOptions): SessionHandle {
  const child = execa(executable, ARGS, {
    cwd,
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
    buffer: false,
    reject: false,
  });
  const normalizer = new ClaudeNormalizer();
  const stderrTail: string[] = [];
  let stopped = false;

  createInterface({ input: child.stdout }).on('line', (line) => {
    try {
      for (const event of normalizer.normalize(JSON.parse(line))) onEvent(event);
    } catch (error) {
      log.warn('Skipping unreadable CLI output:', error);
    }
  });

  createInterface({ input: child.stderr }).on('line', (line) => {
    stderrTail.push(line);
    stderrTail.splice(0, stderrTail.length - STDERR_TAIL_LINES);
  });

  // Writing to a dead process raises this instead of throwing from write().
  child.stdin.on('error', (error) => log.warn('CLI stdin failed:', error));

  void child.then((result) => {
    if (stopped) return;
    const detail = stderrTail.join('\n') || `exit code ${String(result.exitCode)}`;
    onEvent({ type: 'error', message: detail });
  });

  return {
    send(text) {
      const message = { role: 'user', content: text };
      const line = { type: 'user', message, parent_tool_use_id: null, session_id: '' };
      child.stdin.write(`${JSON.stringify(line)}\n`);
    },
    stop() {
      stopped = true;
      if (child.pid !== undefined) treeKill(child.pid);
    },
  };
}

export const claudeProvider: AgentProvider = {
  id: 'claude-code',
  detect: detectClaude,
  startSession,
};
