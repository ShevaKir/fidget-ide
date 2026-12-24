import { expect, test, type Page } from '@playwright/test';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createHarness, launch, openFromLauncher, openTrusted, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

async function open(mode: string, env: Record<string, string> = {}) {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: mode, ...env } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  return { app, page };
}

async function send(page: Page, text: string) {
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill(text);
  await prompt.press('Enter');
}

const inspector = (page: Page) => page.getByRole('region', { name: 'Agent overview' });
const context = (page: Page) => inspector(page).getByRole('region', { name: 'Context' });
const plan = (page: Page) => inspector(page).getByRole('region', { name: 'Plan' });
const model = (page: Page) => page.getByRole('button', { name: 'Model' });
const memory = (page: Page) =>
  inspector(page).getByRole('region', { name: 'Instructions and memory' });
const savedCard = (page: Page) => memory(page).getByRole('group', { name: 'The agent remembered' });
const limits = (page: Page) => inspector(page).getByRole('region', { name: 'Limits' });
const memoryFolder = () => path.join(harness.root, 'memory');
const savedFile = () => path.join(memoryFolder(), 'models-from-scad.md');

test('context grows while the agent is still working', async () => {
  const { app, page } = await open('working');
  await expect(context(page)).toContainText('Appears after the first message');

  await send(page, 'first');
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
  await expect(context(page)).toContainText('20%');
  await expect(context(page)).toContainText('40K / 200K · $0.25');
  await expect(model(page)).toContainText('test-1 · from project');
  await expect(inspector(page)).not.toContainText('test-1');
  await app.close();
});

test('shows the breakdown and compacts on request', async () => {
  const { app, page } = await open('simple');
  await send(page, 'first');
  await expect(context(page)).toContainText('20%');

  await context(page).getByRole('button', { name: "What's in context" }).click();
  await expect(context(page).getByRole('listitem')).toHaveText([
    /System and tools\s*10K/,
    /Instructions and memory\s*2K/,
    /Read files\s*5K/,
    /Conversation\s*23K/,
  ]);

  await context(page).getByRole('button', { name: 'Compact', exact: true }).click();
  await expect(context(page).getByRole('button', { name: 'Compacting…' })).toBeDisabled();
  await expect(page.getByRole('log').getByRole('status')).toHaveText('Compacting context…');
  await expect(page.getByRole('log').getByText('Context compacted')).toBeVisible();
  await expect(page.getByRole('log').getByRole('status')).toBeHidden();
  await expect(context(page)).toContainText('8%');
  await app.close();
});

test('shows the plan from plan mode', async () => {
  const { app, page } = await open('plan');
  await expect(plan(page)).toContainText('The agent has no plan yet');
  await send(page, 'make a plan');
  await expect(plan(page).getByRole('heading', { name: 'The plan' })).toBeVisible();
  await app.close();
});

test('shows agent tasks when they appear in the stream', async () => {
  const { app, page } = await open('tasks');
  await send(page, 'work');
  await expect(plan(page).getByRole('listitem')).toHaveText(['Write the parser', 'Run the tests']);
  await expect(plan(page)).toContainText('1 / 2');
  await app.close();
});

test('follows the active tab', async () => {
  const { app, page } = await open('simple');
  await send(page, 'first');
  await send(page, 'second');
  await expect(context(page)).toContainText('30%');

  await page.getByRole('button', { name: 'New session', exact: true }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(context(page)).toContainText('Appears after the first message');
  await send(page, 'other');
  await expect(context(page)).toContainText('20%');

  await page.getByRole('tab', { name: 'first' }).click();
  await expect(context(page)).toContainText('30%');
  await app.close();
});

test('says when the agent answers with another model', async () => {
  const { app, page } = await open('model-switch');
  await send(page, 'first');
  await expect(model(page)).toContainText('test-2 · switched automatically');
  await expect(page.getByRole('button', { name: 'Stop' })).toBeHidden();
  await send(page, 'second');
  await expect(model(page)).toContainText('test-1 · from project');
  await app.close();
});

test('falls back to the stream when the CLI rejects queries', async () => {
  const { app, page } = await open('broken-queries');
  await send(page, 'first');
  await expect(page.getByRole('log').getByText('still here')).toBeVisible();
  await expect(context(page)).toContainText('50%');
  await expect(context(page)).toContainText('50K / 100K · $0.50');
  await expect(context(page).getByRole('button', { name: "What's in context" })).toBeHidden();
  await app.close();
});

test('shows loaded instructions and the entry the agent saved', async () => {
  const { app, page } = await open('memory');
  await expect(memory(page)).toContainText('Appears after the first message');
  await send(page, 'remember how models are built');

  await expect(memory(page).getByRole('list', { name: 'Instruction files' })).toHaveText(
    /CLAUDE\.md\s*project\s*1\.5K tokens/,
  );
  await expect(savedCard(page)).toContainText('STL files are generated from SCAD');
  await expect(memory(page)).toContainText('Memory · 1 entry');

  await savedCard(page).getByRole('button', { name: 'Keep' }).click();
  await expect(savedCard(page)).toBeHidden();
  expect(existsSync(savedFile())).toBe(true);
  await app.close();
});

test('Delete removes the saved entry from disk', async () => {
  const { app, page } = await open('memory');
  await send(page, 'remember how models are built');
  await savedCard(page).getByRole('button', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete this memory entry?' });
  await expect(dialog).toContainText('models-from-scad');
  expect(existsSync(savedFile())).toBe(true);
  await dialog.getByRole('button', { name: 'Delete' }).click();

  await expect(savedCard(page)).toBeHidden();
  await expect(memory(page)).toContainText('No memory entries');
  expect(existsSync(savedFile())).toBe(false);
  expect(readFileSync(path.join(memoryFolder(), 'MEMORY.md'), 'utf8')).not.toContain('models');
  await app.close();
});

const editor = (page: Page, name: string) => page.getByRole('textbox', { name: `Text of ${name}` });

test('Edit opens the saved entry in a tab and saves it', async () => {
  const { app, page } = await open('memory');
  await send(page, 'remember how models are built');
  await savedCard(page).getByRole('button', { name: 'Edit' }).click();

  await expect(savedCard(page)).toBeHidden();
  const text = editor(page, 'models-from-scad.md');
  await expect(text).toHaveValue(/name: models-from-scad/);
  await text.fill('Use OpenSCAD 2021.');
  await expect(page.getByRole('tab', { name: 'models-from-scad.md •' })).toBeVisible();
  await text.press('ControlOrMeta+s');

  await expect(page.getByRole('tab', { name: 'models-from-scad.md', exact: true })).toBeVisible();
  expect(readFileSync(savedFile(), 'utf8')).toBe('Use OpenSCAD 2021.');
  await app.close();
});

test('deletes an entry from its tab', async () => {
  const { app, page } = await open('memory');
  await send(page, 'remember how models are built');
  await savedCard(page).getByRole('button', { name: 'Keep' }).click();
  await memory(page).getByRole('button', { name: 'Memory · 1 entry' }).click();
  await memory(page).getByRole('list', { name: 'Memory entries' }).getByRole('button').click();

  await page.getByRole('button', { name: 'Delete entry' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  expect(existsSync(savedFile())).toBe(true);
  await page.getByRole('button', { name: 'Delete entry' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('tab', { name: /models-from-scad/ })).toBeHidden();
  await expect(memory(page)).toContainText('No memory entries');
  expect(existsSync(savedFile())).toBe(false);
  await app.close();
});

test('opens CLAUDE.md in a tab and saves it', async () => {
  const { app, page } = await open('simple');
  await send(page, 'first');
  await memory(page)
    .getByRole('button', { name: /CLAUDE\.md/ })
    .click();

  const text = editor(page, 'CLAUDE.md');
  // The file tab keeps the overview on the session it came from.
  await expect(context(page)).toContainText('20%');
  await text.fill('# Rules\n\nUse tabs.');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
  const file = path.join(harness.root, 'project', 'CLAUDE.md');
  expect(readFileSync(file, 'utf8')).toBe('# Rules\n\nUse tabs.');
  await expect(page.getByRole('button', { name: 'Delete entry' })).toBeHidden();
  await app.close();
});

test('remembers a note for the project', async () => {
  const { app, page } = await open('simple');
  await send(page, 'first');
  const field = memory(page).getByRole('textbox', { name: 'Remember for the project' });
  await field.fill('Run the linter before commits');
  await field.press('Enter');

  await expect(field).toHaveValue('');
  await expect(memory(page)).toContainText('Memory · 1 entry');
  await memory(page).getByRole('button', { name: 'Memory · 1 entry' }).click();
  await expect(memory(page).getByRole('list', { name: 'Memory entries' })).toContainText(
    'Run the linter before commits',
  );
  expect(readdirSync(memoryFolder()).sort()).toEqual([
    'MEMORY.md',
    'run-the-linter-before-commits.md',
  ]);
  await app.close();
});

test('shows limits in a session and the agent state after all sessions close', async () => {
  const { app, page } = await open('simple', { FAKE_CLAUDE_GLOBAL_MD: '1' });
  await expect(limits(page)).toContainText('Appear after the first message');
  await send(page, 'first');

  await expect(limits(page).getByRole('img', { name: '5 hours: 13%' })).toBeVisible();
  await expect(limits(page).getByRole('img', { name: '7 days: 40%' })).toBeVisible();
  await expect(limits(page)).toContainText('updated just now');
  await expect(limits(page)).toContainText('resets');
  await expect(page.getByRole('contentinfo')).not.toContainText('limit');

  const list = page.getByRole('region', { name: 'Sessions' });
  await expect(page.getByRole('log').getByText('pong', { exact: false })).toBeVisible();
  await list.getByText('first').hover();
  await list.getByRole('button', { name: 'Close session' }).click();
  await expect(page.getByText('No open sessions.')).toBeVisible();

  await expect(limits(page).getByRole('img', { name: '5 hours: 13%' })).toBeVisible();
  const global = inspector(page).getByRole('region', { name: 'Global instructions' });
  await global.getByRole('button', { name: /CLAUDE\.md/ }).click();
  await expect(page.getByText('Claude Code 9.9.9')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Text of CLAUDE.md' })).toBeVisible();
  await app.close();
});

test('limits from the last run survive a restart', async () => {
  const first = await open('simple');
  await send(first.page, 'first');
  await expect(limits(first.page).getByRole('img', { name: '5 hours: 13%' })).toBeVisible();
  await first.app.close();

  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'simple' } });
  const page = await openFromLauncher(app, await app.firstWindow(), harness.folder('project'));
  await expect(limits(page).getByRole('img', { name: '5 hours: 13%' })).toBeVisible();
  await expect(limits(page)).toContainText('updated');
  await app.close();
});

test('a limit from 80% shows a label that opens Agent overview', async () => {
  const { app, page } = await open('simple', { FAKE_CLAUDE_LIMIT: '85' });
  await page.getByRole('button', { name: 'Agent overview' }).click();
  await expect(inspector(page)).toBeHidden();
  await send(page, 'first');

  const label = page.getByRole('contentinfo').getByRole('button', { name: '5-hour limit: 85%' });
  await expect(label).toBeVisible();
  await label.click();
  await expect(limits(page).getByRole('img', { name: '5 hours: 85%' })).toBeVisible();
  await label.click();
  await expect(inspector(page)).toBeVisible();
  await app.close();
});

test('the editor shows the file path and reveals the file', async () => {
  const { app, page } = await open('simple');
  await send(page, 'first');
  await memory(page)
    .getByRole('button', { name: /CLAUDE\.md/ })
    .click();
  await expect(editor(page, 'CLAUDE.md')).toBeVisible();

  const file = path.join(harness.root, 'project', 'CLAUDE.md');
  await expect(page.getByTitle(file, { exact: true })).toContainText('CLAUDE.md');

  await app.evaluate(({ shell }) => {
    const shown: string[] = [];
    (globalThis as { shown?: string[] }).shown = shown;
    shell.showItemInFolder = (item) => void shown.push(item);
  });
  await page.getByRole('button', { name: /^Show in / }).click();
  await expect
    .poll(() => app.evaluate(() => (globalThis as { shown?: string[] }).shown))
    .toEqual([file]);
  await app.close();
});

test.describe('problems, permissions and tools', () => {
  const problems = (page: Page) => inspector(page).getByRole('region', { name: 'Problems' });
  const overviewButton = (page: Page) =>
    page
      .getByRole('navigation', { name: 'Right tools' })
      .getByRole('button', { name: 'Agent overview' });

  test('shows problems at once and lights the window button', async () => {
    const { app, page } = await open('problems');
    await expect(overviewButton(page)).not.toHaveAttribute('data-indicator', 'error');
    await send(page, 'go');

    await expect(problems(page)).toContainText('MCP server broken failed to start');
    await expect(problems(page)).toContainText('ENOENT');
    await expect(problems(page)).toContainText('Hook PreToolUse:Bash failed');
    await expect(problems(page)).toContainText('lint failed');
    await expect(problems(page)).toContainText('Blocked: Bash rm a.txt');
    await expect(problems(page)).toContainText('rule Bash(rm:*)');
    await expect(overviewButton(page)).toHaveAttribute('data-indicator', 'error');
    await app.close();
  });

  test('closes problems one by one and clears the window button', async () => {
    const { app, page } = await open('problems');
    await send(page, 'go');
    await expect(problems(page)).toContainText('Blocked: Bash rm a.txt');
    await expect(problems(page)).toContainText('Hook PreToolUse:Bash failed');
    await expect(problems(page)).toContainText('MCP server broken');

    await problems(page).getByRole('button', { name: 'Close: Blocked: Bash rm a.txt' }).click();
    await expect(problems(page)).not.toContainText('Blocked: Bash rm a.txt');
    await expect(problems(page)).toContainText('MCP server broken');
    await expect(overviewButton(page)).toHaveAttribute('data-indicator', 'error');

    await problems(page)
      .getByRole('button', { name: /^Close: Hook/ })
      .click();
    await problems(page)
      .getByRole('button', { name: /^Close: MCP/ })
      .click();
    await expect(problems(page)).toBeHidden();
    await expect(overviewButton(page)).not.toHaveAttribute('data-indicator', 'error');
    await app.close();
  });

  test('wraps a long blocked command inside its box', async () => {
    const { app, page } = await open('problems');
    await send(page, 'go');
    const title = problems(page).getByText('Blocked: Bash rm a.txt');
    await expect(title).toBeVisible();
    const size = await title.evaluate((node) => {
      node.textContent = `Blocked: Bash ${'/very/long/path'.repeat(40)}`;
      const box = node.closest('li');
      return {
        overflow: box ? box.scrollWidth - box.clientWidth : -1,
        lines: node.clientHeight / parseFloat(getComputedStyle(node).lineHeight),
      };
    });
    expect(size.overflow).toBe(0);
    expect(size.lines).toBeLessThan(3.5);
    await page.screenshot({ path: test.info().outputPath('problems.png') });
    await app.close();
  });

  test('keeps routine decisions in a counter and opens the rule', async () => {
    const { app, page } = await open('problems');
    await send(page, 'go');
    const permissions = inspector(page).getByRole('region', { name: 'Permissions' });
    await expect(permissions.getByRole('list', { name: 'Decisions' })).toBeHidden();
    await expect(permissions.getByRole('button', { name: /^Without asking/ })).toHaveText(
      'Without asking: 1',
    );
    // The rules stay in the overview, behind their own counter.
    await permissions.getByRole('button', { name: 'Rules · 2' }).click();
    await expect(permissions.getByRole('list', { name: 'Permission rules' })).toContainText(
      'denyBash(rm:*)',
    );

    await problems(page).getByRole('button', { name: 'Open rule' }).click();
    await expect(page.getByRole('textbox', { name: 'Text of settings.json' })).toBeVisible();
    await app.close();
  });

  test('lists every decision of the session in a tab', async () => {
    const { app, page } = await open('problems');
    await send(page, 'go');
    const permissions = inspector(page).getByRole('region', { name: 'Permissions' });
    await permissions.getByRole('button', { name: /^Without asking/ }).click();

    const tab = page.getByRole('tab', { name: 'Permissions' });
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    const view = page.getByRole('main');
    await expect(view.getByRole('heading', { name: 'Permission decisions' })).toBeVisible();
    // Allowed by a rule and blocked by one: each group lists its calls in full.
    const allowed = view.getByRole('region', { name: 'Bash' }).filter({ hasText: 'ls' });
    await expect(allowed.getByRole('listitem')).toHaveCount(1);
    await expect(allowed.getByRole('listitem')).toContainText('rule Bash(ls:*)');
    await expect(
      view.getByRole('region', { name: 'Bash' }).filter({ hasText: 'rm a.txt' }),
    ).toContainText('rule Bash(rm:*)');

    // One tab per session: a second click goes back to it.
    await page.getByRole('tab').first().click();
    await permissions.getByRole('button', { name: /^Without asking/ }).click();
    await expect(page.getByRole('tab', { name: 'Permissions' })).toHaveCount(1);
    await app.close();
  });

  test('lists tools in short lines and acts on MCP servers', async () => {
    const skillFile = path.join(
      harness.folder('project'),
      '.claude',
      'skills',
      'review-skill',
      'SKILL.md',
    );
    mkdirSync(path.dirname(skillFile), { recursive: true });
    writeFileSync(skillFile, '---\nname: review-skill\n---\nReview.\n');
    const { app, page } = await open('problems');
    await send(page, 'go');
    const tools = inspector(page).getByRole('region', { name: 'Tools' });
    await expect(tools.getByRole('button', { name: 'MCP · 1/2' })).toBeVisible();
    await expect(tools.getByRole('button', { name: 'Skills · 3' })).toBeVisible();
    await expect(tools.getByRole('button', { name: 'Hooks · 2 set · 1 run' })).toBeVisible();
    await tools.getByRole('button', { name: /^Subagents · \d+$/ }).click();
    const subagents = tools.getByRole('list', { name: 'Subagents' });
    await subagents.getByRole('button', { name: /^Built-in · \d+$/ }).click();
    await expect(subagents).toContainText('file-counter');
    await expect(tools).toContainText('Sandbox on');

    await tools.getByRole('button', { name: 'Hooks · 2 set · 1 run' }).click();
    const hooks = tools.getByRole('list', { name: 'Hooks' });
    await expect(hooks).toContainText(
      'PreToolUse · Bashproject · 1 time · last run failednpm run lint',
    );
    await expect(hooks).toContainText('UserPromptSubmitplugin caveman');

    await tools.getByRole('button', { name: 'Skills · 3' }).click();
    const skills = tools.getByRole('list', { name: 'Skills' });
    await expect(skills.getByRole('button', { name: 'Project · 1' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(skills.getByRole('button', { name: 'claude.ai · 1' })).toBeVisible();
    await expect(skills.getByRole('button', { name: 'caveman · 1' })).toBeVisible();
    const review = skills.getByRole('listitem').filter({ hasText: 'review-skill' }).last();
    await review.getByRole('button', { name: 'Add to prompt' }).click();
    await expect(page.getByRole('textbox', { name: 'Message to agent' })).toHaveValue(
      '/review-skill ',
    );
    await tools.getByRole('button', { name: 'MCP · 1/2' }).click();
    const docs = tools.getByRole('switch', { name: 'MCP server docs' });
    await expect(docs).toHaveAttribute('aria-checked', 'true');
    await docs.click();
    await expect(docs).toHaveAttribute('aria-checked', 'false');
    await expect(tools).toContainText('docsdisabled');
    await expect(tools.getByRole('button', { name: 'MCP · 0/2' })).toBeVisible();

    await problems(page).getByRole('button', { name: 'Reconnect' }).click();
    await expect(problems(page)).toContainText('ENOENT: still missing');

    await review.getByRole('button', { name: /^review-skill/ }).click();
    await expect(page.getByRole('textbox', { name: 'Text of SKILL.md' })).toBeVisible();
    await app.close();
  });
});
