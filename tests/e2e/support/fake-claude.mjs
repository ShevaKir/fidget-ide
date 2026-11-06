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

function askPermission(toolName, input, suggestions, extra = {}) {
  emit({
    type: 'control_request',
    request_id: 'req-1',
    request: {
      subtype: 'can_use_tool',
      tool_name: toolName,
      input,
      permission_suggestions: suggestions,
      ...extra,
    },
  });
}

// Shaped like a real request: the rule comes with suggestions that must not be applied.
const bashSuggestions = [
  {
    type: 'addRules',
    rules: [{ toolName: 'Bash', ruleContent: 'mkdir dir-one *' }],
    behavior: 'allow',
    destination: 'localSettings',
  },
  { type: 'addDirectories', directories: ['/tmp'], destination: 'session' },
  { type: 'setMode', mode: 'acceptEdits', destination: 'session' },
];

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

  if (message.type === 'control_response') {
    const result = message.response.response;
    if (result.behavior === 'deny') {
      assistantText('msg_denied', `agent saw: ${result.message}`);
    } else {
      assistantText('msg_done', 'finished after approval');
    }
    emit({ type: 'result', is_error: false, subtype: 'success' });
    return;
  }

  if (message.type === 'control_request') {
    emit({ type: 'control_response', response: { subtype: 'success' } });
    const { subtype } = message.request;
    if (subtype === 'set_permission_mode') {
      // The real CLI reports the mode it actually uses, which may differ from the request.
      emit({ type: 'system', subtype: 'status', permissionMode: 'acceptEdits' });
    }
    if (subtype === 'interrupt') {
      if (mode === 'permission') emit({ type: 'control_cancel_request', request_id: 'req-1' });
      if (mode === 'hang' || mode === 'permission') {
        emit({ type: 'result', is_error: true, subtype: 'error_during_execution' });
      }
    }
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
  if (mode === 'permission') {
    askPermission('Bash', { command: 'mkdir dir-one' }, bashSuggestions, {
      description: 'Create directory dir-one',
    });
    return;
  }
  if (mode === 'write-request') {
    const input = { file_path: '/project/note.txt', content: 'new file content' };
    const content = [{ type: 'tool_use', id: 'tool-1', name: 'Write', input }];
    emit({ type: 'assistant', message: { id: 'msg_w', content } });
    askPermission('Write', input, [bashSuggestions[2]], {
      description: 'note.txt',
      tool_use_id: 'tool-1',
    });
    return;
  }
  if (mode === 'question') {
    const question = {
      question: 'Which color?',
      header: 'Color',
      options: [{ label: 'Red' }, { label: 'Blue', description: 'Calm' }],
      multiSelect: false,
    };
    askPermission('AskUserQuestion', { questions: [question] }, undefined);
    return;
  }
  if (mode === 'plan') {
    askPermission('ExitPlanMode', { plan: '# The plan\n\nDo the thing.' }, undefined);
    return;
  }
  if (mode === 'commands') {
    emit({
      type: 'system',
      subtype: 'init',
      session_id: 'fake',
      model: 'fake',
      claude_code_version: '9.9.9',
      slash_commands: ['review', 'compact'],
    });
    assistantText('msg_ready', 'ready');
    emit({ type: 'result', is_error: false, subtype: 'success' });
    return;
  }
  if (mode === 'slow') {
    setTimeout(() => {
      assistantText(`msg_slow_${turn}`, `done ${turn}`);
      emit({ type: 'result', is_error: false, subtype: 'success' });
    }, 700);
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
