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
const INTERRUPT_TIMEOUT_MS = 5000;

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
  let interruptTimer: NodeJS.Timeout | undefined;
  let requestCount = 0;

  function write(message: unknown): void {
    child.stdin.write(`${JSON.stringify(message)}\n`);
  }

  function kill(): void {
    if (child.pid !== undefined) treeKill(child.pid);
  }

  createInterface({ input: child.stdout }).on('line', (line) => {
    try {
      for (const event of normalizer.normalize(JSON.parse(line))) {
        if (event.type === 'turn_finished') clearTimeout(interruptTimer);
        onEvent(event);
      }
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
    clearTimeout(interruptTimer);
    if (stopped) return;
    const detail = stderrTail.join('\n') || `exit code ${String(result.exitCode)}`;
    onEvent({ type: 'error', message: detail });
  });

  return {
    send(text) {
      const message = { role: 'user', content: text };
      write({ type: 'user', message, parent_tool_use_id: null, session_id: '' });
    },
    interrupt() {
      normalizer.markInterruptRequested();
      requestCount += 1;
      const request = { subtype: 'interrupt' };
      write({ type: 'control_request', request_id: `interrupt-${requestCount}`, request });
      // A stuck CLI must not leave Stop without effect.
      interruptTimer = setTimeout(kill, INTERRUPT_TIMEOUT_MS);
    },
    stop() {
      stopped = true;
      clearTimeout(interruptTimer);
      kill();
    },
  };
}

export const claudeProvider: AgentProvider = {
  id: 'claude-code',
  detect: detectClaude,
  startSession,
};
