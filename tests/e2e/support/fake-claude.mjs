#!/usr/bin/env node
// Stands in for the `claude` CLI: replays a recorded session for every user message,
// so end-to-end tests run offline and without a subscription.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';

const [mode, logFile] = [process.env['FAKE_CLAUDE_MODE'], process.env['FAKE_CLAUDE_LOG']];
const log = (entry) => logFile && appendFileSync(logFile, `${JSON.stringify(entry)}\n`);

// The installed version lives in a file, so `update` can change it like a real update.
const versionFile = process.env['FAKE_CLAUDE_VERSION_FILE'];
function installedVersion() {
  try {
    return readFileSync(versionFile, 'utf8').trim() || '9.9.9';
  } catch {
    return '9.9.9';
  }
}

if (process.argv.includes('--version')) {
  console.log(`${installedVersion()} (Claude Code)`);
  process.exit(0);
}

if (process.argv[2] === 'doctor') {
  console.log(`Claude Code doctor

Running: package-manager (${installedVersion()})
Package manager: ${process.env['FAKE_CLAUDE_INSTALL'] ?? 'homebrew'}
Auto-update channel: ${process.env['FAKE_CLAUDE_CHANNEL'] ?? 'latest'}
`);
  process.exit(0);
}

if (process.argv[2] === 'auth') {
  // `auth status` answers JSON like the real CLI (research, «Статус входа»). `auth login`
  // prints its page and asks for the code from it, as the real one does (recorded
  // 2026-12-01, 2.1.332), then signs in by leaving the code in a marker file.
  const marker = versionFile && `${versionFile}.login`;
  const signedIn = () =>
    process.env['FAKE_CLAUDE_LOGGED_IN'] !== 'no' || (marker && existsSync(marker));
  if (process.argv[3] === 'login') {
    const page = 'https://claude.ai/oauth/authorize?code=true&state=fake';
    process.stdout.write(
      `Opening browser to sign in…\r\nIf the browser didn't open, visit:\r\n` +
        `\x1b]8;;${page}\x07\x1b[94m${page}\x1b[39m\x1b]8;;\x07\r\n` +
        'Paste code here if prompted > ',
    );
    const input = createInterface({ input: process.stdin });
    input.once('line', (code) => {
      if (marker) writeFileSync(marker, code);
      console.log('Login successful.');
      process.exit(0);
    });
  } else {
    console.log(
      JSON.stringify(
        signedIn()
          ? { loggedIn: true, authMethod: 'claude.ai', email: 'test@example.com' }
          : { loggedIn: false },
      ),
    );
    process.exit(0);
  }
}

if (process.argv[2] === 'update') {
  const next = process.env['FAKE_CLAUDE_NEXT_VERSION'];
  if (next && versionFile) writeFileSync(versionFile, next);
  console.log(next ? `Updated to ${next}` : 'Already up to date');
  process.exit(0);
}

log({ event: 'spawn', args: process.argv.slice(2), cwd: process.cwd() });

// A one-shot question, such as a commit message (D-117): the prompt and stdin are echoed back.
// The helper that deletes an artifact talks over stream-json instead, see `artifactHelper`.
if (process.argv.includes('--system-prompt') && !process.argv.includes('--input-format')) {
  let input = '';
  process.stdin.on('data', (chunk) => (input += chunk));
  process.stdin.on('end', () => {
    log({ event: 'oneshot', input });
    const system = process.argv[process.argv.indexOf('--system-prompt') + 1] ?? '';
    let result;
    if (system.startsWith('You explain')) {
      // An explaining button (D-142): the first line of its input and the asked language.
      const language = /Reply in (\w+)/.exec(system)?.[1] ?? '';
      result = `**Fake answer** in ${language} about: ${input.split('\n')[0]}`;
    } else if (system.includes('.gitignore')) {
      // A starter .gitignore (D-121): one line per folder it was shown, so a test sees its input.
      const folders = [...input.matchAll(/^(\S+\/)$/gm)].map((match) => match[1]);
      result = ['# fake agent', ...folders].join('\n');
    } else {
      const files = [...input.matchAll(/^ (\S+) +\|/gm)].map((match) => match[1]).join(', ');
      result = `chore: update ${files || 'files'}`;
    }
    console.log(JSON.stringify({ type: 'result', is_error: false, result }));
    process.exit(0);
  });
} else {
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

  // The 5-hour load in percent; recorded limits are replaced so tests know the value.
  const limitPercent = Number(process.env['FAKE_CLAUDE_LIMIT'] ?? 13);
  const fiveHourResetsAt = Date.now() + 2 * 3600 * 1000;
  const sevenDayResetsAt = Date.now() + 4 * 24 * 3600 * 1000;

  function limitEvent() {
    return {
      type: 'rate_limit_event',
      rate_limit_info: {
        rateLimitType: 'five_hour',
        utilization: limitPercent / 100,
        resetsAt: Math.floor(fiveHourResetsAt / 1000),
        unifiedWindows: {
          five_hour: {
            utilization: limitPercent / 100,
            resetsAt: Math.floor(fiveHourResetsAt / 1000),
          },
          seven_day: { utilization: 0.4, resetsAt: Math.floor(sevenDayResetsAt / 1000) },
        },
      },
    };
  }

  function emit(message) {
    const output = message.type === 'rate_limit_event' ? limitEvent() : message;
    process.stdout.write(`${JSON.stringify(output)}\n`);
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
    '',
    '```md',
    '## Notes',
    '',
    '- **one**',
    '```',
  ].join('\n');

  // Outside the project, like the real `~/.claude/projects/<name>/memory/`.
  const memoryFolder = path.join(process.cwd(), '..', 'memory') + path.sep;

  const MAX_TOKENS = 200000;
  let usedTokens = 20000;
  let costUsd = 0;

  /** Like CLI 2.1.336: the window comes from the launch flags (research, claude-cli.md). */
  function autocompactState() {
    const args = process.argv;
    const fromEnv = process.env['FAKE_CLAUDE_AUTOCOMPACT_ENV'];
    if (fromEnv) return { window: Number(fromEnv), source: 'env', enabled: true };
    const settingsAt = args.indexOf('--settings');
    let flagSettings = {};
    try {
      if (settingsAt >= 0) flagSettings = JSON.parse(args[settingsAt + 1] ?? '{}');
    } catch {
      // A path to a settings file, not inline JSON.
    }
    if (flagSettings.autoCompactEnabled === false) {
      return { window: MAX_TOKENS, source: 'auto', enabled: false };
    }
    const flagAt = args.indexOf('--autocompact');
    const size = flagAt >= 0 ? args[flagAt + 1] : 'auto';
    if (size !== 'auto') return { window: Number(size), source: 'settings', enabled: true };
    return { window: MAX_TOKENS, source: 'experiment', enabled: true };
  }

  function contextAnswer() {
    const read = 5000;
    const autocompact = autocompactState();
    const maxTokens = autocompact.window;
    return {
      categories: [
        { id: 'system_prompt', tokens: 10000, kind: 'used' },
        { id: 'memory_files', tokens: 2000, kind: 'used' },
        { id: 'messages', tokens: usedTokens - 12000, kind: 'used' },
        { id: 'free_space', tokens: maxTokens - usedTokens, kind: 'free' },
      ],
      totalTokens: usedTokens,
      maxTokens,
      rawMaxTokens: maxTokens,
      percentage: Math.round((usedTokens / maxTokens) * 100),
      autocompactSource: autocompact.source,
      autoCompactThreshold: autocompact.enabled ? maxTokens - 33000 : undefined,
      isAutoCompactEnabled: autocompact.enabled,
      messageBreakdown: { toolCallsByType: [{ name: 'Read', callTokens: 10, resultTokens: read }] },
      memoryFiles: [
        { path: path.join(process.cwd(), 'CLAUDE.md'), type: 'Project', tokens: 1500 },
        { path: path.join(memoryFolder, 'MEMORY.md'), type: 'AutoMem', tokens: 500 },
        ...(process.env['FAKE_CLAUDE_GLOBAL_MD']
          ? [
              {
                path: path.join(process.cwd(), '..', 'global', 'CLAUDE.md'),
                type: 'User',
                tokens: 300,
              },
            ]
          : []),
      ],
    };
  }

  const disabledServers = new Set();

  const queryAnswers = {
    // Like the real answer, with an account the app must never read.
    initialize: () => ({
      agents: [
        { name: 'Explore', description: 'Fast read-only search agent. Finds files and symbols.' },
        { name: 'file-counter', description: 'Counts files in a folder.', model: 'haiku' },
        { name: 'caveman:builder', description: 'Small edits.' },
      ],
      account: { email: 'someone@example.com' },
    }),
    get_context_usage: contextAnswer,
    get_usage: () => ({
      session: { total_cost_usd: costUsd },
      rate_limits: {
        five_hour: {
          utilization: limitPercent,
          resets_at: new Date(fiveHourResetsAt).toISOString(),
        },
        seven_day: { utilization: 40, resets_at: new Date(sevenDayResetsAt).toISOString() },
      },
    }),
    get_plan: () => ({ exists: false }),
    get_memory_dialog: () => ({
      files: [],
      folders: [{ kind: 'auto', path: memoryFolder, label: 'Open auto-memory folder' }],
      memories: [],
      auto_memory: { enabled: true, toggleable: true, status: 'on' },
    }),
    get_settings: () => ({
      applied: { model: 'claude-test-1' },
      sources: [{ source: 'projectSettings', settings: { model: 'test-1' } }],
      effective: { sandbox: { enabled: mode === 'problems' } },
      errors: [],
    }),
    mcp_status: () => ({
      mcpServers:
        mode === 'problems'
          ? [
              { name: 'docs', status: disabledServers.has('docs') ? 'disabled' : 'connected' },
              { name: 'broken', status: 'failed', error: 'ENOENT: no such file or directory' },
            ]
          : [],
    }),
    get_skills_dialog: () => ({
      skills:
        mode === 'problems'
          ? [
              {
                name: 'review-skill',
                description: 'Reviews a diff. Use for reviews.',
                source: 'user',
                tokens: 300,
                state: 'on',
              },
              {
                name: 'caveman:caveman',
                description: 'Short answers.',
                source: 'plugin',
                tokens: 200,
                state: 'on',
              },
              {
                name: 'anthropic-skills:pdf',
                description: 'PDF files.',
                source: 'claude.ai sync',
                tokens: 250,
                state: 'off',
              },
            ]
          : [],
    }),
    get_hooks_listing: () => ({
      events: [],
      hooks:
        mode === 'problems'
          ? [
              {
                event: 'PreToolUse',
                matcher: 'Bash',
                source: 'projectSettings',
                commandText: 'npm run lint',
              },
              {
                event: 'UserPromptSubmit',
                matcher: '',
                source: 'pluginHook',
                pluginName: 'caveman@caveman',
                commandText: 'node tracker.js',
              },
            ]
          : [],
    }),
    mcp_toggle: (request) => {
      if (request.enabled) disabledServers.delete(request.serverName);
      else disabledServers.add(request.serverName);
      return {};
    },
    list_permission_rules: () => ({
      state: {
        rules:
          mode === 'problems'
            ? [
                { behavior: 'allow', rule: 'Bash(ls:*)', source: 'projectSettings' },
                { behavior: 'deny', rule: 'Bash(rm:*)', source: 'projectSettings' },
              ]
            : rulesFromFiles(),
      },
    }),
  };

  /** Like the real CLI, the rules come from the settings files and change with them. */
  function rulesFromFiles() {
    const files = [
      [
        'userSettings',
        process.env['CLAUDE_CONFIG_DIR'] &&
          path.join(process.env['CLAUDE_CONFIG_DIR'], 'settings.json'),
      ],
      ['projectSettings', path.join(process.cwd(), '.claude', 'settings.json')],
      ['localSettings', path.join(process.cwd(), '.claude', 'settings.local.json')],
    ];
    const rules = [];
    for (const [source, file] of files) {
      if (!file) continue;
      let settings;
      try {
        settings = JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        continue;
      }
      for (const behavior of ['allow', 'deny', 'ask']) {
        for (const rule of settings.permissions?.[behavior] ?? []) {
          rules.push({ behavior, rule, source, editability: 'persistent' });
        }
      }
    }
    return rules;
  }

  /** A turn's worth of work, as the Inspector sees it. */
  function grow() {
    usedTokens += 20000;
    costUsd += 0.25;
  }

  /**
   * Artifacts as CLI 2.1.358 reports them (fixture `artifacts.jsonl`): the first turn uses the
   * built-in tool, later ones the MCP server. The deleting helper is a process of its own.
   */
  const page = { url: 'https://claude.ai/artifact/FakePage', title: 'Test report' };
  const pageId = '11111111-2222-4333-8444-555555555555';
  let artifactAsk = null;

  function askArtifact(id, name, input, request, onAllow) {
    emit({
      type: 'assistant',
      message: { id: `msg_${id}`, content: [{ type: 'tool_use', id, name, input }] },
    });
    artifactAsk = { id, onAllow };
    emit({
      type: 'control_request',
      request_id: `req-${id}`,
      request: { subtype: 'can_use_tool', tool_name: name, tool_use_id: id, input, ...request },
    });
  }

  function artifactResult(id, content, data, isError = false) {
    const block = { type: 'tool_result', tool_use_id: id, content, is_error: isError };
    emit({ type: 'user', message: { content: [block] }, tool_use_result: data });
  }

  function listArtifacts(artifacts) {
    emit({ type: 'system', subtype: 'session_metadata', metadata: { artifacts } });
  }

  function artifactTurn(number) {
    const file = path.join(process.cwd(), 'report.html');
    const stamp = { ...page, kind: 'frame', updated_at: new Date().toISOString() };
    if (number === 1) {
      const request = {
        input: {
          file_path: file,
          __artifactPublishTarget: null,
          __artifactRoomJoinDisclosed: false,
        },
        description: 'create an artifact from "report.html"',
        decision_reason: 'Claude wants to publish "report.html". It stays private to you.',
      };
      askArtifact('art-1', 'Artifact', { file_path: file }, request, () => {
        listArtifacts([stamp]);
        const saved = { ...page, path: file, artifact_id: pageId, updated: false };
        artifactResult('art-1', 'Published', { ...saved, audience: 'owner', seq: 1 });
      });
      return;
    }
    if (number === 2) {
      const tool = 'mcp__claude-artifacts__publish_files';
      const input = { slug: page.url, files: [{ as: 'index.html', path: file }] };
      const request = {
        input: { slug: page.url, files: [{ as: 'index.html', uri: 'artifact-file://x/y' }] },
        description: 'Updates the artifact "Test report".',
        permission_suggestions: [{ type: 'addRules', rules: [{ toolName: tool }] }],
      };
      askArtifact('art-2', tool, input, request, () => {
        listArtifacts([stamp]);
        const text = JSON.stringify({ ...page, slug: pageId, seq: 2, read: 'owner' });
        artifactResult('art-2', [{ type: 'text', text }], { content: [{ type: 'text', text }] });
      });
      return;
    }
    const tool = 'mcp__claude-artifacts__delete_artifact';
    const request = {
      description: 'Deletes the artifact "Test report".',
      permission_suggestions: [],
      suppress_always_allow_rule: true,
      default_to_no: true,
    };
    askArtifact('art-3', tool, { slug: pageId, artifact_title: page.title }, request, () => {
      listArtifacts(null);
      const text = JSON.stringify({ deleted: true, slug: pageId });
      artifactResult('art-3', [{ type: 'text', text }], { content: [{ type: 'text', text }] });
    });
  }

  /** First tries another artifact, which must be refused, then the one it was asked about. */
  function artifactHelper(prompt) {
    if (prompt.startsWith('List')) {
      log({ event: 'listed' });
      if (process.env['FAKE_ARTIFACT_LIST'] === 'fail') {
        emit({ type: 'result', is_error: false, subtype: 'success', result: 'Not signed in.' });
        return;
      }
      const day = (n) => new Date(Date.UTC(2026, 10, n)).toISOString();
      const item = (n, extra) => ({
        slug: `account-${n}`,
        title: `Account page ${n}`,
        rel: 'mine',
        updated_at: day(n),
        url: `https://claude.ai/artifact/Account${n}`,
        ...extra,
      });
      const artifacts = Array.from({ length: 12 }, (_, i) => item(12 - i));
      artifacts[0] = item(12, { type_title: 'Docs', made_from_type: true });
      artifacts.push(item(20, { title: 'Not mine', rel: 'shared' }));
      if (process.env['FAKE_ARTIFACT_KNOWN']) {
        artifacts.push(item(21, { url: process.env['FAKE_ARTIFACT_KNOWN'], title: 'Old report' }));
      }
      const input = { limit: 500 };
      const name = 'mcp__claude-artifacts__list_artifacts';
      const content = [{ type: 'tool_use', id: 'list-1', name, input }];
      emit({ type: 'assistant', message: { id: 'msg_list', content } });
      const text = JSON.stringify({ artifacts });
      artifactResult('list-1', [{ type: 'text', text }], { content: [{ type: 'text', text }] });
      return;
    }
    const url = /https:\/\/\S+/.exec(prompt)?.[0];
    const done = (result) => emit({ type: 'result', is_error: false, subtype: 'success', result });
    if (process.env['FAKE_ARTIFACT_DELETE'] === 'fail') {
      done('The artifact was not found.');
      return;
    }
    const other = { action: 'delete', url: 'https://claude.ai/artifact/Other' };
    askArtifact('del-1', 'Artifact', other, {}, () => log({ event: 'deleted', url: other.url }));
    artifactAsk.onDeny = () => {
      const input = { action: 'delete', url };
      askArtifact('del-2', 'Artifact', input, {}, () => {
        log({ event: 'deleted', url });
        artifactResult('del-2', 'Artifact deleted', { artifact_delete: { url, deleted: true } });
        done('Deleted.');
      });
    };
  }

  let turn = 0;
  createInterface({ input: process.stdin }).on('line', (line) => {
    const message = JSON.parse(line);
    const isQuery = message.type === 'control_request' && message.request.subtype in queryAnswers;
    log({ event: isQuery ? 'query' : 'message', message });

    if (message.type === 'control_response' && artifactAsk) {
      const { id, onAllow, onDeny } = artifactAsk;
      artifactAsk = null;
      const { behavior, message: reason } = message.response.response;
      if (behavior === 'allow') onAllow();
      else artifactResult(id, reason, `Error: ${reason}`, true);
      if (onDeny) onDeny();
      else if (!process.argv.includes('--system-prompt')) {
        assistantText(`msg_after_${id}`, `artifact step ${turn} done`);
        emit({ type: 'result', is_error: false, subtype: 'success' });
      }
      return;
    }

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
      const { subtype } = message.request;
      const answer = queryAnswers[subtype];
      // Remote Control as CLI 2.1.346 does it: bridge ready, the link, then connected.
      if (subtype === 'remote_control') {
        const respond = (fields) =>
          emit({
            type: 'control_response',
            response: { request_id: message.request_id, ...fields },
          });
        if (!message.request.enabled) {
          respond({ subtype: 'success' });
        } else if (mode === 'remote-refused') {
          respond({ subtype: 'error', error: 'Remote Control is not enabled for this account' });
        } else {
          emit({ type: 'system', subtype: 'bridge_state', state: 'ready' });
          respond({
            subtype: 'success',
            response: {
              session_url: 'https://claude.ai/code/session_test',
              connect_url: 'https://claude.ai/code?environment=',
              keeps_session_on_exit: false,
            },
          });
          emit({ type: 'system', subtype: 'bridge_state', state: 'connected', bridge_epoch: 1 });
        }
        return;
      }
      // Like the real CLI: a server that cannot start fails to reconnect with the same error.
      if (subtype === 'mcp_reconnect') {
        emit({
          type: 'control_response',
          response: {
            request_id: message.request_id,
            subtype: 'error',
            error: 'ENOENT: still missing',
          },
        });
        return;
      }
      const failing = mode === 'broken-queries' && answer;
      emit({
        type: 'control_response',
        response: {
          request_id: message.request_id,
          subtype: failing ? 'error' : 'success',
          ...(failing ? { error: 'Unknown request' } : {}),
          ...(answer && !failing ? { response: answer(message.request) } : {}),
        },
      });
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

    if (mode === 'send-now' && message.type === 'user' && message.priority) {
      // Like CLI 2.1.332: the message joins the turn after the running tool, and comes back as a replay.
      setTimeout(() => {
        emit({
          type: 'user',
          message: {
            content: [{ type: 'tool_result', tool_use_id: `tool-${turn}`, content: 'ok' }],
          },
        });
        emit({ type: 'user', isReplay: true, uuid: message.uuid, message: message.message });
        assistantText(`msg_read_${turn}`, `agent read: ${message.message.content}`);
        emit({ type: 'result', is_error: false, subtype: 'success' });
      }, 800);
      return;
    }

    turn += 1;
    grow();
    if (message.message.content === '/compact') {
      // Compaction takes a while, long enough to see that it is running.
      setTimeout(() => {
        usedTokens = 15000;
        emit({ type: 'system', subtype: 'compact_boundary' });
        emit({ type: 'result', is_error: false, subtype: 'success' });
      }, 600);
      return;
    }
    if (mode === 'problems') {
      // Shaped like CLI 2.1.323: a rule allows ls, a rule blocks rm, a hook fails.
      const call = (id, command) =>
        emit({
          type: 'assistant',
          message: {
            id: `msg_${id}`,
            content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }],
          },
        });
      const result = (id, content, decision, reasonType, isError = false) =>
        emit({
          type: 'user',
          message: {
            content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }],
          },
          tool_result_meta: [
            { id, permission_decision: { decision, source: 'config', reason_type: reasonType } },
          ],
        });
      emit({
        type: 'system',
        subtype: 'init',
        session_id: 'fake-problems',
        model: 'fake',
        claude_code_version: '9.9.9',
        mcp_servers: [
          { name: 'docs', status: 'connected' },
          { name: 'broken', status: 'failed' },
        ],
        skills: ['review-skill'],
        agents: ['general-purpose', 'file-counter'],
      });
      emit({
        type: 'system',
        subtype: 'hook_started',
        hook_id: 'h1',
        hook_name: 'PreToolUse:Bash',
      });
      emit({
        type: 'system',
        subtype: 'hook_response',
        hook_id: 'h1',
        hook_name: 'PreToolUse:Bash',
        exit_code: 1,
        outcome: 'error',
        stderr: 'lint failed\n',
      });
      call('t-ls', 'ls');
      result('t-ls', 'a.txt', 'accept', 'other');
      call('t-rm', 'rm a.txt');
      emit({
        type: 'system',
        subtype: 'permission_denied',
        tool_name: 'Bash',
        tool_use_id: 't-rm',
        decision_reason_type: 'rule',
      });
      result('t-rm', 'Permission denied.', 'reject', 'rule', true);
      assistantText(`msg_problems_${turn}`, 'done');
      emit({ type: 'result', is_error: false, subtype: 'success' });
      return;
    }
    if (mode === 'working') {
      // A long tool: it has started, and neither its result nor the turn's end has come.
      const toolInput = { command: 'sleep 60' };
      const content = [{ type: 'tool_use', id: `tool-${turn}`, name: 'Bash', input: toolInput }];
      emit({ type: 'assistant', message: { id: `msg_work_${turn}`, content } });
      return;
    }
    if (mode === 'send-now') {
      // The tool runs until a message is sent into the turn.
      const content = [
        { type: 'tool_use', id: `tool-${turn}`, name: 'Bash', input: { command: 'make' } },
      ];
      emit({ type: 'assistant', message: { id: `msg_send_now_${turn}`, content } });
      return;
    }
    if (mode === 'model-switch') {
      const model = turn === 1 ? 'claude-test-2' : 'claude-test-1';
      const content = [{ type: 'text', text: `reply ${turn}` }];
      emit({ type: 'assistant', message: { id: `msg_model_${turn}`, model, content } });
      emit({ type: 'result', is_error: false, subtype: 'success' });
      return;
    }
    if (mode === 'broken-queries') {
      emit({
        type: 'assistant',
        message: {
          id: `msg_broken_${turn}`,
          content: [{ type: 'text', text: 'still here' }],
          usage: { input_tokens: 40000, output_tokens: 10000 },
        },
      });
      emit({
        type: 'result',
        is_error: false,
        subtype: 'success',
        total_cost_usd: 0.5,
        modelUsage: { 'claude-test-1': { contextWindow: 100000 } },
      });
      return;
    }
    if (mode === 'tasks') {
      const taskEvents = [
        { task: { id: '1', subject: 'Write the parser' } },
        { task: { id: '2', subject: 'Run the tests' } },
        { success: true, taskId: '1', statusChange: { from: 'pending', to: 'completed' } },
      ];
      for (const tool_use_result of taskEvents) {
        emit({ type: 'user', message: { content: [] }, tool_use_result });
      }
      emit({ type: 'result', is_error: false, subtype: 'success' });
      return;
    }
    if (mode === 'memory') {
      // Same shape as the entry the agent wrote in the 0.2.0 recording.
      const file = path.join(memoryFolder, 'models-from-scad.md');
      const content = [
        '---',
        'name: models-from-scad',
        'description: STL files are generated from SCAD in /models; do not edit STL by hand',
        'metadata:',
        '  type: project',
        '---',
        '',
        'STL files are generated from SCAD in /models.',
        '',
      ].join('\n');
      const input = { file_path: file, content };
      const toolUse = { type: 'tool_use', id: 'tool-memory', name: 'Write', input };
      emit({ type: 'assistant', message: { id: 'msg_memory', content: [toolUse] } });
      mkdirSync(memoryFolder, { recursive: true });
      writeFileSync(file, content);
      writeFileSync(
        path.join(memoryFolder, 'MEMORY.md'),
        '- [Models](models-from-scad.md) — SCAD\n',
      );
      const result = { type: 'tool_result', tool_use_id: 'tool-memory', content: 'File created' };
      emit({ type: 'user', message: { content: [result] } });
      assistantText('msg_memory_done', 'noted');
      emit({ type: 'result', is_error: false, subtype: 'success' });
      return;
    }
    if (mode === 'edit-file') {
      // "edit notes.md" makes the agent write that file in the project, as an Edit call would.
      const content = String(message.message.content);
      if (!/^edit\s+/.test(content)) {
        // Requests from the Changes window: only heard, nothing is written.
        assistantText(`msg_heard_${turn}`, `heard: ${content.split('\n')[0]}`);
        emit({ type: 'result', is_error: false, subtype: 'success' });
        return;
      }
      const name = content.split(/\s+/)[1] ?? '';
      const file = path.join(process.cwd(), name);
      const id = `tool-edit-${turn}`;
      const input = { file_path: file, old_string: '', new_string: 'edited by agent' };
      emit({
        type: 'assistant',
        message: {
          id: `msg_edit_${turn}`,
          content: [{ type: 'tool_use', id, name: 'Edit', input }],
        },
      });
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, 'edited by agent\n');
      emit({
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] },
      });
      assistantText(`msg_edit_done_${turn}`, `edited ${name}`);
      emit({ type: 'result', is_error: false, subtype: 'success' });
      return;
    }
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
      const allowed = rulesFromFiles().some(
        (rule) =>
          rule.behavior === 'allow' && (rule.rule === 'Bash' || rule.rule.startsWith('Bash(mkdir')),
      );
      if (allowed) {
        assistantText('msg_ruled', 'made it without asking');
        emit({ type: 'result', is_error: false, subtype: 'success' });
        return;
      }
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
      const input = { plan: '# The plan\n\nDo the thing.' };
      const content = [{ type: 'tool_use', id: 'tool-plan', name: 'ExitPlanMode', input }];
      emit({ type: 'assistant', message: { id: 'msg_plan', content } });
      askPermission('ExitPlanMode', input, undefined);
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
    if (mode === 'subagent') {
      const tool = (id, name, input, parent = null) =>
        emit({
          type: 'assistant',
          parent_tool_use_id: parent,
          message: { id: `msg_${id}`, content: [{ type: 'tool_use', id, name, input }] },
        });
      const done = (id, content, parent = null) =>
        emit({
          type: 'user',
          parent_tool_use_id: parent,
          message: { content: [{ type: 'tool_result', tool_use_id: id, content }] },
        });
      tool('agent-1', 'Agent', { description: 'List files', subagent_type: 'Explore' });
      tool('sub-1', 'Bash', { command: 'ls' }, 'agent-1');
      done('sub-1', 'a.txt', 'agent-1');
      tool('sub-2', 'Read', { file_path: 'a.txt' }, 'agent-1');
      setTimeout(() => {
        done('sub-2', 'hello', 'agent-1');
        done('agent-1', 'Found a.txt');
        assistantText(`msg_sub_${turn}`, 'subagent finished');
        emit({ type: 'result', is_error: false, subtype: 'success' });
      }, 1500);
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
    if (mode === 'artifact') {
      if (process.argv.includes('--system-prompt')) artifactHelper(message.message.content);
      else artifactTurn(turn);
      return;
    }
    if (mode === 'thinking') {
      // Like the real CLI: two thinking blocks of one message come as two lines with one id.
      const steps = 30;
      const step = (index) => {
        const id = `msg_think_${index}`;
        const tool = { type: 'tool_use', id: `t-${index}`, name: 'Bash', input: { command: 'ls' } };
        for (const block of [
          { type: 'thinking', thinking: '' },
          { type: 'thinking', thinking: '' },
          tool,
        ]) {
          emit({
            type: 'assistant',
            message: { id, content: [block] },
            ...(block === tool ? {} : { thinking_duration_ms: 2000 }),
          });
        }
        const result = { type: 'tool_result', tool_use_id: tool.id, content: 'ok' };
        emit({ type: 'user', message: { content: [result] } });
        if (index + 1 < steps) return void setTimeout(step, 20, index + 1);
        assistantText('msg_think_end', 'all steps done');
        emit({ type: 'result', is_error: false, subtype: 'success' });
      };
      step(0);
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
      process.stdout.write(
        `${JSON.stringify(recorded).replaceAll('"msg_', `"msg_turn${turn}_`)}\n`,
      );
    }
  });
}
