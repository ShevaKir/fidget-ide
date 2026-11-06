#!/usr/bin/env node
// Stands in for the `claude` CLI: replays a recorded session for every user message,
// so end-to-end tests run offline and without a subscription.
import { appendFileSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const [mode, logFile] = [process.env['FAKE_CLAUDE_MODE'], process.env['FAKE_CLAUDE_LOG']];
const log = (entry) => logFile && appendFileSync(logFile, `${JSON.stringify(entry)}\n`);

if (process.argv.includes('--version')) {
  console.log('9.9.9 (Claude Code)');
  process.exit(0);
}

log({ event: 'spawn', args: process.argv.slice(2), cwd: process.cwd() });
process.on('SIGTERM', () => {
  log({ event: 'sigterm' });
  process.exit(0);
});

const fixture = new URL('../../fixtures/claude/simple-partial.jsonl', import.meta.url);
const recorded = readFileSync(fixture, 'utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line))
  .filter((line) => line.dir === 'out')
  .map((line) => line.msg);

let turn = 0;
createInterface({ input: process.stdin }).on('line', (line) => {
  log({ event: 'message', message: JSON.parse(line) });
  turn += 1;

  if (mode === 'crash') {
    console.error('fake claude crashed');
    process.exit(1);
  }

  // A new id per turn, like the real CLI, keeps replies as separate items.
  for (const message of recorded) {
    const text = JSON.stringify(message).replaceAll('"msg_', `"msg_turn${turn}_`);
    process.stdout.write(`${text}\n`);
  }
});
