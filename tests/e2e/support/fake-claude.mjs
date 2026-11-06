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

function loadTurn(name) {
  const url = new URL(`../../fixtures/claude/${name}.jsonl`, import.meta.url);
  const messages = readFileSync(url, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((line) => line.dir === 'out' && line.msg.type !== 'control_request')
    .map((line) => line.msg);
  // Keep only the first turn of multi-turn recordings.
  return messages.slice(0, messages.findIndex((message) => message.type === 'result') + 1);
}

function emit(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function assistantText(id, text) {
  emit({ type: 'assistant', message: { id, content: [{ type: 'text', text }] } });
}

const markdownReply = [
  '# Result',
  '',
  'See [the docs](https://example.com/docs) and <img src=x onerror="window.pwned=1"> raw HTML.',
  '',
  '```ts',
  'const answer: number = 42;',
  '```',
].join('\n');

let turn = 0;
createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line);
  log({ event: 'message', message });

  if (message.type === 'control_request') {
    emit({ type: 'control_response', response: { subtype: 'success' } });
    if (mode === 'hang')
      emit({ type: 'result', is_error: true, subtype: 'error_during_execution' });
    return;
  }

  turn += 1;
  if (mode === 'crash') {
    console.error('fake claude crashed');
    process.exit(1);
  }
  if (mode === 'hang') {
    assistantText('msg_hang', 'working on it');
    return;
  }
  if (mode === 'ignore-interrupt') {
    assistantText('msg_ignore', 'working on it');
    process.stdin.pause();
    return;
  }
  if (mode === 'markdown') {
    assistantText('msg_md', markdownReply);
    emit({ type: 'result', is_error: false, subtype: 'success' });
    return;
  }
  if (mode === 'background') {
    emit({ type: 'system', subtype: 'background_tasks_changed', tasks: [{ task_id: 'a' }] });
    assistantText('msg_bg', 'started a subagent');
    emit({ type: 'result', is_error: false, subtype: 'success' });
    setTimeout(() => {
      emit({ type: 'system', subtype: 'background_tasks_changed', tasks: [] });
    }, 800);
    return;
  }
  if (mode === 'long') {
    for (let index = 0; index < 3000; index++) assistantText(`msg_${index}`, `line ${index}`);
    emit({ type: 'result', is_error: false, subtype: 'success' });
    return;
  }

  // A new id per turn, like the real CLI, keeps replies as separate items.
  const recording = mode === 'tools' ? 'multi-turn-allow' : 'simple-partial';
  for (const recorded of loadTurn(recording)) {
    process.stdout.write(`${JSON.stringify(recorded).replaceAll('"msg_', `"msg_turn${turn}_`)}\n`);
  }
});
