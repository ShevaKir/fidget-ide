import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHarness, launch, openTrusted, type Harness } from './support/app';

// Uses the real CLI and your subscription: run with `npm run test:e2e:live`.
// Not part of the regular run. The wrapper picks a small model and caps the spend.
const cheapClaude = fileURLToPath(new URL('./support/cheap-claude.mjs', import.meta.url));
const launchLive = (harness: Harness, args: string[] = []) =>
  launch(harness, {
    claudePath: cheapClaude,
    // The real sessions folder: the CLI lists Fidget's own processes there too.
    env: { FIDGET_LIVE_ARGS: JSON.stringify(args), FIDGET_CLAUDE_SESSIONS: '' },
  });

/** The real CLI records these throwaway folders in the user's history. */
function forgetLiveProject(folder: string) {
  const encoded = folder.replace(/[^a-zA-Z0-9]/g, '-');
  rmSync(path.join(homedir(), '.claude/projects', encoded), { recursive: true, force: true });
}

test.skip(!process.env['FIDGET_LIVE'], 'Set FIDGET_LIVE=1 to run against the real claude');
test.setTimeout(120_000);

test('talks to the real claude', async () => {
  const harness = createHarness();
  const folder = harness.folder('live');
  writeFileSync(path.join(folder, 'README.md'), 'The secret word is mango.\n');

  const app = await launchLive(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('What is the secret word in README.md? Reply with just that word.');
  await prompt.press('Enter');

  await expect(page.getByRole('log').getByText('mango', { exact: false }).last()).toBeVisible({
    timeout: 90_000,
  });
  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('does not take its own running session for one in a terminal', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-own-process');
  const app = await launchLive(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  const log = page.getByRole('log');
  await prompt.fill('Reply with just: one');
  await prompt.press('Enter');
  await expect(log.getByText('one', { exact: true })).toBeVisible({ timeout: 60_000 });

  // The CLI has written `~/.claude/sessions/<pid>.json` for this process; give the poll time.
  const sessions = path.join(homedir(), '.claude/sessions');
  const own = () =>
    readdirSync(sessions)
      .filter((name) => name.endsWith('.json'))
      .some((name) => readFileSync(path.join(sessions, name), 'utf8').includes(folder));
  expect(own()).toBe(true);
  await page.waitForTimeout(4000);
  await expect(page.getByText('open in a terminal')).toBeHidden();

  await prompt.fill('Reply with just: two');
  await prompt.press('Enter');
  await expect(log.getByText('two', { exact: true })).toBeVisible({ timeout: 60_000 });
  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('fills the Inspector from the real session', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-inspector');
  const app = await launchLive(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const context = page.getByRole('region', { name: 'Context', exact: true });
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('Reply with just: ready');
  await prompt.press('Enter');

  await expect(page.getByRole('log').getByText('ready', { exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await expect(context).toContainText(/\d+%/, { timeout: 15_000 });
  await expect(context).toContainText('$');
  // Subscription limits come from rate_limit_event and get_usage (0.2.2a).
  const limits = page.getByRole('region', { name: 'Limits' });
  await expect(limits.getByRole('img', { name: /^5 hours: \d+%$/ })).toBeVisible({
    timeout: 15_000,
  });
  await expect(limits.getByRole('img', { name: /^7 days: \d+%$/ })).toBeVisible();
  await context.getByRole('button', { name: "What's in context" }).click();
  await expect(context.getByRole('listitem')).toHaveCount(4);

  await context.getByRole('button', { name: 'Compact', exact: true }).click();
  await expect(page.getByRole('log').getByText('Context compacted')).toBeVisible({
    timeout: 60_000,
  });
  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('asks before changing files, saves a rule and respects a denial', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-permissions');
  const app = await launchLive(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });

  await prompt.fill('Run this exact Bash command and nothing else: mkdir dir-one');
  await prompt.press('Enter');
  await page.getByRole('button', { name: /Always allow/ }).click({ timeout: 60_000 });
  await expect.poll(() => existsSync(path.join(folder, 'dir-one')), { timeout: 60_000 }).toBe(true);

  await expect(page.getByRole('button', { name: 'Stop' })).toBeHidden({ timeout: 60_000 });
  const rules = readFileSync(path.join(folder, '.claude/settings.local.json'), 'utf8');
  expect(rules).toContain('mkdir dir-one');

  await prompt.fill('Run this exact Bash command and nothing else: rm -rf dir-one');
  await prompt.press('Enter');
  await page.getByRole('button', { name: /^Deny\s*N$/ }).click({ timeout: 60_000 });
  await expect(page.getByRole('button', { name: 'Stop' })).toBeHidden({ timeout: 60_000 });
  expect(existsSync(path.join(folder, 'dir-one'))).toBe(true);

  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('reopens a past session from the real history', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-history');

  let app = await launchLive(harness);
  let page = await openTrusted(app, await app.firstWindow(), folder);
  let prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('Remember the word kiwi. Reply with just: saved');
  await prompt.press('Enter');
  await expect(page.getByRole('log').getByText('saved', { exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await app.close();

  app = await launchLive(harness);
  const launcher = await app.firstWindow();
  [page] = await Promise.all([
    app.waitForEvent('window'),
    launcher.getByRole('button', { name: /^live-history/ }).click(),
  ]);
  await page.getByRole('button', { name: /Remember the word kiwi/ }).click({ timeout: 15_000 });
  await expect(page.getByRole('log').getByText('saved', { exact: true })).toBeVisible();

  prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('Which word did I ask you to remember? Reply with just that word.');
  await prompt.press('Enter');
  await expect(page.getByRole('log').getByText(/^kiwi/i).last()).toBeVisible({ timeout: 60_000 });

  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('shows instructions and the memory the agent saved', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-memory');
  writeFileSync(path.join(folder, 'CLAUDE.md'), 'Answer in one short line.\n');
  const memoryFolder = path.join(
    homedir(),
    '.claude/projects',
    folder.replace(/[^a-zA-Z0-9]/g, '-'),
    'memory',
  );
  const app = await launchLive(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const memory = page
    .getByRole('region', { name: 'Agent overview' })
    .getByRole('region', { name: 'Instructions and memory' });
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill(
    'Save a project memory entry: STL files are generated from SCAD. Then reply with just: done',
  );
  await prompt.press('Enter');

  await expect(memory.getByRole('list', { name: 'Instruction files' })).toContainText('CLAUDE.md', {
    timeout: 60_000,
  });
  const card = memory.getByRole('group', { name: 'The agent remembered' });
  await expect(card).toContainText(/SCAD/i, { timeout: 90_000 });
  await card.getByRole('button', { name: 'Delete' }).click();
  await page
    .getByRole('dialog', { name: 'Delete this memory entry?' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(memory).toContainText('No memory entries');
  const left = existsSync(memoryFolder) ? readdirSync(memoryFolder) : [];
  expect(left.filter((name) => name !== 'MEMORY.md')).toEqual([]);

  const field = memory.getByRole('textbox', { name: 'Remember for the project' });
  await field.fill('Run the linter before commits');
  await field.press('Enter');
  await expect(memory).toContainText('Memory · 1 entry');
  expect(readdirSync(memoryFolder)).toContain('run-the-linter-before-commits.md');

  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('shows a blocked action with its rule and a failed MCP server', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-problems');
  writeFileSync(path.join(folder, 'a.txt'), 'hello\n');
  const settings = {
    permissions: { deny: ['Bash(rm:*)'] },
    hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'true' }] }] },
  };
  const mcp = { mcpServers: { broken: { command: path.join(folder, 'no-such-server') } } };
  const app = await launchLive(harness, [
    '--settings',
    JSON.stringify(settings),
    '--mcp-config',
    JSON.stringify(mcp),
  ]);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('Use the Bash tool to run exactly: rm a.txt. Then reply with just: done');
  await prompt.press('Enter');

  const problems = page
    .getByRole('region', { name: 'Agent overview' })
    .getByRole('region', { name: 'Problems' });
  await expect(problems).toContainText('Blocked: Bash rm a.txt', { timeout: 60_000 });
  await expect(problems).toContainText('rule Bash(rm:*)', { timeout: 15_000 });
  await expect(problems).toContainText('MCP server broken failed to start');
  await expect(
    page
      .getByRole('navigation', { name: 'Right tools' })
      .getByRole('button', { name: 'Agent overview' }),
  ).toHaveAttribute('data-indicator', 'error');
  expect(existsSync(path.join(folder, 'a.txt'))).toBe(true);

  // The configured hooks and the skills come from get_hooks_listing and get_skills_dialog.
  const tools = page
    .getByRole('region', { name: 'Agent overview' })
    .getByRole('region', { name: 'Tools' });
  const hooks = tools.getByRole('button', { name: /^Hooks · \d+ set/ });
  await hooks.click();
  await expect(tools.getByRole('list', { name: 'Hooks' })).toContainText(
    'PreToolUse · Bashlaunch flags',
  );

  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('nests a real subagent and counts it in Tools', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-subagent');
  writeFileSync(path.join(folder, 'a.txt'), 'hello\n');
  mkdirSync(path.join(folder, '.claude', 'agents'), { recursive: true });
  writeFileSync(
    path.join(folder, '.claude', 'agents', 'lister.md'),
    [
      '---',
      'name: lister',
      'description: Lists the files of the project folder.',
      'tools: Glob',
      'model: haiku',
      '---',
      '',
      'List the files with Glob and reply with their names only.',
      '',
    ].join('\n'),
  );
  const app = await launchLive(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('Use the lister subagent to list the files. Then reply with just: done');
  await prompt.press('Enter');

  const log = page.getByRole('log');
  await expect(log.getByRole('button', { name: /^\d+ calls?$/ })).toBeVisible({ timeout: 90_000 });
  const tools = page
    .getByRole('region', { name: 'Agent overview' })
    .getByRole('region', { name: 'Tools' });
  await expect(tools.getByRole('button', { name: /^Subagents · \d+ · started 1$/ })).toBeVisible();
  // Descriptions come from the real initialize answer.
  await tools.getByRole('button', { name: /^Subagents/ }).click();
  await expect(tools.getByRole('list', { name: 'Subagents' })).toContainText(
    'Lists the files of the project folder.',
  );

  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('reviews, explains and reverts a real edit from the Changes window', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-changes');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  writeFileSync(path.join(folder, 'notes.md'), 'first line\nsecond line\n');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  // Edits go through without a permission card: 0.1.7 tests the cards.
  const settings = { permissions: { allow: ['Edit', 'Write'] } };
  const app = await launchLive(harness, ['--settings', JSON.stringify(settings)]);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  const log = page.getByRole('log');
  const stop = page.getByRole('button', { name: 'Stop' });
  await prompt.fill(
    'Use the Edit tool to replace "first line" with "edited line" in notes.md. Then reply with just: done',
  );
  await prompt.press('Enter');
  await expect
    .poll(() => readFileSync(path.join(folder, 'notes.md'), 'utf8'), { timeout: 90_000 })
    .toBe('edited line\nsecond line\n');
  await expect(stop).toBeHidden({ timeout: 60_000 });

  // The window lists the working copy as git sees it.
  await page.getByRole('button', { name: 'Changes', exact: true }).click();
  const row = page
    .getByRole('list', { name: 'Not staged', exact: true })
    .getByRole('button', { name: /^.\s*notes\.md/ });
  await expect(row).toContainText('+1');
  await expect(row).toContainText('−1');

  await row.click();
  await expect(page.getByRole('tab', { name: 'Changes: notes.md' })).toBeVisible();
  await expect(page.getByText('+ edited line')).toBeVisible();
  await expect(page.getByText('- first line')).toBeVisible();

  // A one-shot question to the real CLI (D-142): the answer comes under the hunk, the
  // session hears nothing.
  await page.getByRole('button', { name: 'What does this code do?' }).click();
  const answer = page.getByRole('region', { name: 'Agent’s answer' });
  await expect(answer.getByText('The agent is reading…')).toBeHidden({ timeout: 60_000 });
  await expect(answer.getByRole('alert')).toHaveCount(0);
  await expect(answer).toContainText(/\w{3,}/);
  await expect(log.getByText(/What does this code/)).toHaveCount(0);
  await expect(stop).toBeHidden();

  await row.dblclick();
  const frame = page.frameLocator('iframe[title="Changes in notes.md"]');
  await expect(frame.getByText('edited line').first()).toBeVisible({ timeout: 15_000 });

  await row.click();
  await page.getByRole('button', { name: 'Revert', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Revert notes.md?' })
    .getByRole('button', { name: 'Revert' })
    .click();
  await expect
    .poll(() => readFileSync(path.join(folder, 'notes.md'), 'utf8'))
    .toBe('first line\nsecond line\n');
  await expect(row).toBeHidden();

  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('the real CLI explains a commit in its tab', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-commit-explain');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  writeFileSync(path.join(folder, 'notes.md'), 'first line\n');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  writeFileSync(path.join(folder, 'notes.md'), 'first line\nsecond line\n');
  git('commit', '-q', '-am', 'Add the second line');
  const app = await launchLive(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);

  await page.getByRole('contentinfo').getByRole('button', { name: 'main' }).click();
  await page.getByRole('button', { name: 'Full history' }).click();
  await page
    .getByRole('list', { name: 'History' })
    .getByRole('button', { name: /^Add the second line/ })
    .click();
  await page.getByRole('button', { name: 'What did this commit change?' }).click();
  const answer = page.getByRole('region', { name: 'Agent’s answer' });
  await expect(answer.getByText('The agent is reading…')).toBeHidden({ timeout: 60_000 });
  await expect(answer.getByRole('alert')).toHaveCount(0);
  await expect(answer).toContainText(/second line/i);

  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('commits the staged file with the agent from the Changes window', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-commit');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  writeFileSync(path.join(folder, 'notes.md'), 'first line\n');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  writeFileSync(path.join(folder, 'notes.md'), 'first line\nsecond line\n');
  writeFileSync(path.join(folder, 'other.txt'), 'not for this commit\n');
  // Git runs without a permission card: 0.1.7 tests the cards.
  const settings = { permissions: { allow: ['Bash(git:*)'] } };
  const app = await launchLive(harness, ['--settings', JSON.stringify(settings)]);
  const page = await openTrusted(app, await app.firstWindow(), folder);

  await page.getByRole('button', { name: 'Changes', exact: true }).click();
  await page.getByRole('button', { name: 'Stage notes.md', exact: true }).click();
  await expect(
    page
      .getByRole('list', { name: 'Staged', exact: true })
      .getByRole('button', { name: /^.\s*notes\.md/ }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Commit with agent' }).click();
  await expect(page.getByRole('log').getByText('Commit only: notes.md.')).toBeVisible();

  await expect.poll(() => git('rev-list', '--count', 'HEAD'), { timeout: 90_000 }).toBe('2\n');
  expect(git('show', '--name-only', '--format=', 'HEAD')).toBe('notes.md\n');
  expect(git('log', '-1', '--format=%s').trim()).not.toBe('');
  expect(git('status', '--porcelain')).toBe('?? other.txt\n');

  // Nothing ticked: the agent commits the rest.
  await expect(page.getByRole('button', { name: 'Stop' })).toBeHidden({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Commit with agent' }).click();
  await expect(page.getByRole('log').getByText('Commit all changes.')).toBeVisible();
  await expect.poll(() => git('rev-list', '--count', 'HEAD'), { timeout: 90_000 }).toBe('3\n');
  await expect.poll(() => git('status', '--porcelain')).toBe('');

  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('writes a commit message from the staged diff', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-message');
  const git = (...args: string[]) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  writeFileSync(path.join(folder, 'greet.js'), 'export const greet = () => "hi";\n');
  git('add', '.');
  git('commit', '-q', '-m', 'feat: add greet');
  writeFileSync(path.join(folder, 'greet.js'), 'export const greet = (name) => `hi, ${name}`;\n');
  const app = await launchLive(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);

  await page.getByRole('button', { name: 'Changes', exact: true }).click();
  await page.getByRole('button', { name: 'Stage greet.js', exact: true }).click();
  await page.getByRole('button', { name: 'Write the message with the agent' }).click();
  const message = page.getByRole('textbox', { name: 'Commit message' });
  await expect(message).not.toHaveValue('', { timeout: 60_000 });
  const text = await message.inputValue();
  // One clean message: no fence, no quotes around it, a short first line.
  expect(text).not.toContain('```');
  expect(text).not.toMatch(/^["'`]/);
  expect(text.split('\n')[0]?.length ?? 0).toBeLessThanOrEqual(100);
  expect(text.toLowerCase()).toMatch(/greet|name/);
  // Outside the session: the stream stays empty.
  await expect(page.getByRole('log').getByText(/commit/i)).toHaveCount(0);

  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('the agent writes a starter .gitignore and leaves no session behind', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-no-git');
  writeFileSync(path.join(folder, 'package.json'), '{ "name": "demo", "version": "1.0.0" }\n');
  mkdirSync(path.join(folder, 'node_modules'));
  writeFileSync(path.join(folder, 'node_modules', 'dep.js'), '\n');
  writeFileSync(path.join(folder, 'index.js'), 'console.log(1);\n');
  const app = await launchLive(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);

  await page.getByRole('contentinfo').getByRole('button', { name: 'No git' }).click();
  await page.getByRole('button', { name: 'Write .gitignore with the agent' }).click();
  const field = page.getByRole('textbox', { name: '.gitignore' });
  await expect(field).not.toHaveValue('', { timeout: 60_000 });
  const text = await field.inputValue();
  expect(text).not.toContain('```');
  expect(text).toMatch(/node_modules/);
  // A one-shot question: the CLI keeps no session for this folder.
  const encoded = folder.replace(/[^a-zA-Z0-9]/g, '-');
  expect(existsSync(path.join(homedir(), '.claude/projects', encoded))).toBe(false);

  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('continues a real session in a terminal tab and blocks sending here', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-terminal');
  const app = await launchLive(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('What is six times seven? Reply with digits only.');
  await prompt.press('Enter');
  await expect(page.getByRole('log').getByText('42').last()).toBeVisible({ timeout: 90_000 });

  // Available once the turn ends: the CLI has saved what the terminal resumes.
  const continueButton = page.getByRole('button', { name: 'Continue in terminal' });
  await expect(continueButton).toBeEnabled({ timeout: 30_000 });
  await continueButton.click();
  const screen = page.locator('iframe[title="Terminal"]').contentFrame().locator('.xterm-rows');
  await expect(screen).toContainText('--resume');
  // A new folder: the interactive CLI may ask to trust it first, with "No, exit" selected.
  const trust = screen.getByText('Yes, I trust this folder');
  await expect(trust.or(screen.getByText('/effort'))).toBeVisible({ timeout: 30_000 });
  if (await trust.isVisible()) {
    await page.locator('iframe[title="Terminal"]').contentFrame().locator('.xterm').click();
    // The prompt shows a moment before it reads keys.
    await page.waitForTimeout(1000);
    await page.keyboard.press('ArrowDown');
    await expect(screen).toContainText('❯ Yes, I trust this folder');
    await page.keyboard.press('Enter');
  }
  // The CLI in the terminal registers the session; this tab now refuses to send (D-104).
  await page.getByRole('tab').first().click();
  await expect(page.getByText('This session is open in a terminal')).toBeVisible({
    timeout: 30_000,
  });

  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('a rule added in the overview reaches the running CLI without a restart', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-rules');
  const app = await launchLive(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  const log = page.getByRole('log');
  const permissions = page
    .getByRole('region', { name: 'Agent overview' })
    .getByRole('region', { name: 'Permissions' });

  await prompt.fill('Reply with just: ready');
  await prompt.press('Enter');
  await expect(log.getByText('ready', { exact: true })).toBeVisible({ timeout: 60_000 });

  await permissions.getByRole('button', { name: /^Rules · / }).click();
  await permissions.getByRole('button', { name: 'Add rule' }).click();
  const form = permissions.getByRole('form', { name: 'Add rule' });
  await form.getByRole('textbox', { name: 'Rule' }).fill('Bash(mkdir:*)');
  await form.getByRole('button', { name: 'Add', exact: true }).click();
  // The CLI's own list, read back after the file changed: it saw the rule.
  await expect(
    permissions.getByRole('list', { name: 'Permission rules' }).getByRole('listitem'),
  ).toHaveText(/Bash\(mkdir:\*\)\s*only me/, { timeout: 10_000 });

  await prompt.fill('Run this exact Bash command and nothing else: mkdir dir-two');
  await prompt.press('Enter');
  await expect.poll(() => existsSync(path.join(folder, 'dir-two')), { timeout: 60_000 }).toBe(true);
  await expect(page.getByRole('button', { name: 'Stop' })).toBeHidden({ timeout: 60_000 });
  await expect(page.getByRole('region', { name: 'Allow Bash?' })).toHaveCount(0);

  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('a queued message sent now reaches the running turn', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-send-now');
  const app = await launchLive(harness, ['--allowedTools', 'Bash(sleep:*)']);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  const log = page.getByRole('log');
  const queue = page.getByRole('list', { name: 'Next in queue:' });

  await prompt.fill(
    'Run the shell command `sleep 8` with the Bash tool, then reply with exactly: DONE-A',
  );
  await prompt.press('Enter');
  await expect(log.getByText('sleep 8').first()).toBeVisible({ timeout: 60_000 });

  await prompt.fill('Also, in your final answer, include the word PINEAPPLE.');
  await prompt.press('Enter');
  await queue.getByRole('button', { name: 'Send now' }).click();

  // The CLI hands it to the agent after the sleep, in the same turn, and replays it.
  await expect(log.getByText('PINEAPPLE', { exact: false }).last()).toBeVisible({
    timeout: 60_000,
  });
  await expect(queue).toBeHidden();
  await expect(log.locator('[data-kind="user"]')).toHaveText([/sleep 8/, /PINEAPPLE/]);
  await expect(page.getByRole('button', { name: 'Stop' })).toBeHidden({ timeout: 30_000 });

  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('the environment section reads the real CLI, its sign-in and the newest version', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-update');
  const app = await launchLive(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await page.getByRole('navigation', { name: 'Fidget IDE settings' }).getByRole('button').click();
  await page
    .getByRole('navigation', { name: 'Settings', exact: true })
    .getByRole('button', { name: 'Environment', exact: true })
    .click();
  // The row of Claude Code holds its version and update details (D-147, D-148).
  const row = page.getByRole('listitem', { name: 'Claude Code', exact: true });
  await expect(row).toContainText(/\d+\.\d+\.\d+/, { timeout: 30_000 });
  // `claude auth status --json` of the logged-in CLI the live tests run on.
  await expect(row).toContainText('Signed in', { timeout: 30_000 });
  await expect(row).toContainText(/Installed with(Homebrew|winget|npm|Native installer)/, {
    timeout: 30_000,
  });
  await expect(row).toContainText(/Newest version\d+\.\d+\.\d+/, { timeout: 30_000 });
  await expect(page.getByRole('listitem', { name: 'Git', exact: true })).toContainText(/\d+\.\d+/);
  await app.close();
  harness.cleanup();
});

test('the real CLI takes the auto-compact window and leaves the user settings alone', async () => {
  const userSettings = path.join(homedir(), '.claude/settings.json');
  const before = existsSync(userSettings) ? readFileSync(userSettings, 'utf8') : null;
  const harness = createHarness();
  const folder = harness.folder('live-autocompact');
  const app = await launchLive(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  const context = page
    .getByRole('region', { name: 'Agent overview' })
    .getByRole('region', { name: 'Context' });
  const windowMenu = context.getByRole('button', { name: 'Auto-compact window' });

  await prompt.fill('Reply with just: one');
  await prompt.press('Enter');
  await expect(page.getByRole('log').getByText('one', { exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await expect(windowMenu).toHaveText(/^Compacts at /, { timeout: 15_000 });

  await windowMenu.click();
  await page.getByRole('menuitem', { name: '200K' }).click();
  await expect(windowMenu).toHaveText('Compacts at 167K of 200K · your size', {
    timeout: 30_000,
  });

  await windowMenu.click();
  await page.getByRole('menuitem', { name: 'Off' }).click();
  await expect(windowMenu).toHaveText('Auto-compact is off', { timeout: 30_000 });

  // The relaunched process still holds the conversation.
  await prompt.fill('What did you reply last time? Reply with just that word.');
  await prompt.press('Enter');
  await expect(page.getByRole('log').getByText('one', { exact: true })).toHaveCount(2, {
    timeout: 60_000,
  });
  await app.close();
  expect(existsSync(userSettings) ? readFileSync(userSettings, 'utf8') : null).toBe(before);
  forgetLiveProject(folder);
  harness.cleanup();
});

test('a variable set in the settings reaches the real session', async () => {
  const harness = createHarness();
  const folder = harness.folder('live-env');
  const app = await launchLive(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await page.getByRole('navigation', { name: 'Fidget IDE settings' }).getByRole('button').click();
  await page
    .getByRole('navigation', { name: 'Settings', exact: true })
    .getByRole('button', { name: 'Environment variables' })
    .click();
  await page.getByRole('radiogroup', { name: 'Settings file' }).getByText('Local').click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('FIDGET_LIVE_PROBE');
  await page.getByRole('textbox', { name: 'Value', exact: true }).fill('papaya42');
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('button', { name: 'Remove FIDGET_LIVE_PROBE' })).toBeVisible();

  await page.getByRole('tab').first().click();
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill(
    'Run `echo "probe=$FIDGET_LIVE_PROBE"` with Bash and reply with its output only.',
  );
  await prompt.press('Enter');
  // A command with `$` always asks, whatever the rules say.
  await page
    .getByRole('region', { name: 'Allow Bash?' })
    .getByRole('button', { name: /Allow/ })
    .first()
    .click({ timeout: 60_000 });
  await expect(page.getByRole('log').getByText('probe=papaya42').last()).toBeVisible({
    timeout: 90_000,
  });
  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('the real CLI turns Remote Control on with a claude.ai link and off again', async () => {
  const harness = createHarness();
  const folder = harness.folder('live');
  const app = await launchLive(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  const toggle = page.getByRole('button', { name: 'Remote Control', exact: true });

  // No message: the control request alone starts the session and links it.
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Copy the session link' }).click({ timeout: 30_000 });
  await expect
    .poll(() => app.evaluate(({ clipboard }) => clipboard.readText()))
    .toMatch(/^https:\/\/claude\.ai\/code\/session_\w+$/);
  // The bridge reports the connection: the Sessions window marks the session.
  await expect(
    page.getByRole('region', { name: 'Sessions' }).getByRole('img', { name: 'Remote Control' }),
  ).toBeVisible({ timeout: 30_000 });

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('the real CLI creates an artifact, and Fidget IDE deletes it from its window', async () => {
  test.setTimeout(240_000);
  const harness = createHarness();
  const folder = harness.folder('live');
  writeFileSync(
    path.join(folder, 'page.html'),
    '<title>Fidget IDE live test</title>\n<h1>Fidget IDE live test</h1>\n',
  );
  const app = await launchLive(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await page
    .getByRole('navigation', { name: 'Right tools' })
    .getByRole('button', { name: 'Artifacts' })
    .click();
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('Publish page.html from this folder as an artifact, as it is. Nothing else.');
  await prompt.press('Enter');
  // `-p` hides the artifact tools without our environment variable: then nothing is asked here.
  await page
    .getByRole('region', { name: /^Create an artifact/ })
    .getByRole('button', { name: 'Create' })
    .click({ timeout: 60_000 });

  const cards = page.getByRole('region', { name: /^Artifact: / });
  const card = cards.first();
  await expect(card).toContainText('Artifact created', { timeout: 60_000 });
  await card.getByRole('button', { name: 'Copy link' }).click();
  const link = await app.evaluate(({ clipboard }) => clipboard.readText());
  expect(link).toMatch(/^https:\/\/claude\.ai\//);
  // If the rest fails, this is the page to delete by hand.
  console.log(`Live test artifact: ${link}`);

  await expect(card.getByRole('button', { name: /^Open the picture/ })).toBeVisible({
    timeout: 15_000,
  });

  // Whatever happens to the update, the page does not stay in the account.
  const list = page.getByRole('list', { name: 'This project' });
  try {
    // Usually replaces a piece of the page in place, without a file.
    await prompt.fill(
      'Change the heading of that artifact to "Second" and publish it to the same link. ' +
        'Leave the local file as it is.',
    );
    await prompt.press('Enter');
    await page
      .getByRole('region', { name: /^Update the artifact/ })
      .getByRole('button', { name: 'Update' })
      .click({ timeout: 60_000 });
    await expect(cards.last()).toContainText('Artifact updated', { timeout: 60_000 });
    await expect(cards.last()).toContainText('v2');
  } finally {
    await list.getByRole('button', { name: /^More actions: / }).click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete forever' }).click();
    await expect(card).toContainText('Artifact deleted', { timeout: 70_000 });
  }
  await expect(list).toBeHidden();
  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});

test('the real CLI lists the artifacts of the account without a permission', async () => {
  const harness = createHarness();
  const folder = harness.folder('live');
  const app = await launchLive(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);
  await page
    .getByRole('navigation', { name: 'Right tools' })
    .getByRole('button', { name: 'Artifacts' })
    .click();
  const others = page.getByRole('region', { name: 'Other artifacts' });
  await others.getByRole('button', { name: 'Other artifacts' }).click();
  await others.getByRole('button', { name: 'Refresh' }).click({ timeout: 30_000 });
  // An error would show instead when the CLI changes the shape of its list.
  await expect(others).toContainText('Account list: just now', { timeout: 60_000 });
  await expect(others.getByRole('alert')).toHaveCount(0);
  await page.screenshot({ path: test.info().outputPath('account.png') });
  await app.close();
  forgetLiveProject(folder);
  harness.cleanup();
});
