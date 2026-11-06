import { expect, test, type Page } from '@playwright/test';
import {
  claudeLog,
  createHarness,
  launch,
  openTrusted,
  trackPageErrors,
  type Harness,
} from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

function responses(harness: Harness) {
  return claudeLog(harness)
    .map((entry) => entry['message'] as Record<string, never> | undefined)
    .filter((message) => message?.['type'] === 'control_response')
    .map(
      (message) =>
        (message?.['response'] as unknown as { response: Record<string, unknown> }).response,
    );
}

function controls(harness: Harness) {
  return claudeLog(harness)
    .map((entry) => entry['message'] as Record<string, never> | undefined)
    .filter((message) => message?.['type'] === 'control_request')
    .map((message) => message?.['request'] as unknown as Record<string, unknown>);
}

async function send(page: Page, text: string) {
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill(text);
  await prompt.press('Enter');
}

const stream = (page: Page) => page.getByRole('log', { name: 'Session stream' });
const statusDot = (page: Page) => page.getByRole('tab').locator('span').first();

test('shows the agent reply', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'ping');
  await expect(stream(page).getByText('ping')).toBeVisible();
  await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();
  await app.close();
});

test('keeps one process across messages, in the project folder', async () => {
  const folder = harness.folder('a');
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), folder);

  await send(page, 'first');
  await expect(stream(page).getByText('pong', { exact: false })).toHaveCount(1);
  await send(page, 'second');
  await expect(stream(page).getByText('pong', { exact: false })).toHaveCount(2);

  const log = claudeLog(harness);
  const spawns = log.filter((entry) => entry['event'] === 'spawn');
  expect(spawns).toHaveLength(1);
  expect(spawns[0]?.['cwd']).toBe(folder);
  expect(spawns[0]?.['args']).toEqual(expect.arrayContaining(['--permission-mode', 'manual']));
  expect(log.filter((entry) => entry['event'] === 'message')).toHaveLength(2);
  await app.close();
});

test('Shift+Enter adds a line and blank input is not sent', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });

  await prompt.press('Enter');
  await prompt.pressSequentially('one');
  await prompt.press('Shift+Enter');
  await prompt.pressSequentially('two');
  await expect(prompt).toHaveValue('one\ntwo');
  expect(claudeLog(harness)).toEqual([]);
  await app.close();
});

test('stops the process when the window closes', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
  await send(page, 'ping');
  await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();

  await page.close();
  await expect
    .poll(() => claudeLog(harness).some((entry) => entry['event'] === 'sigterm'))
    .toBe(true);
  await app.close();
});

test('shows a crash of the CLI as an error', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'crash' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'ping');
  await expect(stream(page).getByText('fake claude crashed')).toBeVisible();
  await app.close();
});

test('reports a missing CLI', async () => {
  const app = await launch(harness, { claudePath: '/does/not/exist/claude' });
  const launcher = await app.firstWindow();
  await expect(launcher.getByText('Claude Code not found')).toBeVisible();

  const page = await openTrusted(app, launcher, harness.folder('a'));
  await send(page, 'ping');
  await expect(stream(page).getByText('Claude Code is not installed')).toBeVisible();
  await app.close();
});

test('shows tool calls collapsed and expands them', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'tools' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'write a file');
  const row = stream(page).getByRole('button', { name: /Write.*hello\.txt/ });
  await expect(row).toBeVisible();
  await expect(row).toContainText('+1');
  await expect(stream(page).getByText('File created successfully')).toBeHidden();

  await row.click();
  await expect(stream(page).getByText('File created successfully')).toBeVisible();
  await expect(stream(page).getByRole('button', { name: /Thought for/ })).toBeVisible();
  await app.close();
});

test('renders Markdown, colors code and keeps raw HTML inert', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'markdown' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
  const errors = trackPageErrors(page);

  await send(page, 'markdown');
  await expect(stream(page).getByRole('heading', { name: 'Result' })).toBeVisible();
  await expect(stream(page).locator('img')).toHaveCount(0);
  await expect(stream(page).locator('pre code span').first()).toBeVisible();

  const colored = await stream(page)
    .locator('pre code span')
    .evaluateAll((spans) => new Set(spans.map((span) => getComputedStyle(span).color)).size);
  expect(colored).toBeGreaterThan(1);
  expect(await page.evaluate(() => 'pwned' in window)).toBe(false);
  expect(errors).toEqual([]);
  await app.close();
});

test('opens links outside the app only for safe protocols', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'markdown' } });
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    (globalThis as { opened?: string[] }).opened = opened;
    shell.openExternal = async (url) => {
      opened.push(url);
    };
  });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'markdown');
  await stream(page).getByRole('link', { name: 'the docs' }).click();
  await page.evaluate(() => window.fidget.openExternal('file:///etc/passwd'));

  await expect
    .poll(() => app.evaluate(() => (globalThis as { opened?: string[] }).opened))
    .toEqual(['https://example.com/docs']);
  await app.close();
});

test('Stop ends the turn and keeps the session', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'hang' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'long task');
  await expect(stream(page).getByText('working on it')).toBeVisible();
  await page.getByRole('button', { name: 'Stop' }).click();

  await expect(stream(page).getByText('Stopped')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop' })).toBeHidden();

  const log = claudeLog(harness);
  expect(log.filter((entry) => entry['event'] === 'spawn')).toHaveLength(1);
  expect(log.some((entry) => entry['event'] === 'sigterm')).toBe(false);
  await app.close();
});

test('Stop kills a CLI that ignores the interrupt', async () => {
  test.slow();
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'ignore-interrupt' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'long task');
  await expect(stream(page).getByText('working on it')).toBeVisible();
  await page.getByRole('button', { name: 'Stop' }).click();

  await expect
    .poll(() => claudeLog(harness).some((entry) => entry['event'] === 'sigterm'), {
      timeout: 10_000,
    })
    .toBe(true);
  await app.close();
});

test('stays running until background tasks finish', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'background' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'spawn a subagent');
  await expect(stream(page).getByText('started a subagent')).toBeVisible();
  await expect(statusDot(page)).toHaveClass(/running/);
  await expect(statusDot(page)).toHaveClass(/done/);
  await app.close();
});

test('keeps a long stream light and does not fight manual scrolling', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'long' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'long output');
  await expect(stream(page).getByText('line 2999')).toBeVisible();
  expect(await stream(page).locator('[data-index]').count()).toBeLessThan(100);

  const scroller = page.locator('[role=log]').locator('..');
  await scroller.evaluate((element) => {
    element.scrollTop = 0;
  });
  await page.waitForTimeout(150);
  await expect(stream(page).getByText('line 0', { exact: true })).toBeVisible();
  await app.close();
});

test.describe('permissions', () => {
  const card = (page: Page) => page.getByRole('region', { name: 'Allow Bash?' });

  async function askPermission() {
    const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'permission' } });
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
    await send(page, 'make a folder');
    await expect(card(page)).toBeVisible();
    await expect(statusDot(page)).toHaveClass(/waiting/);
    return { app, page };
  }

  test('allow continues the work', async () => {
    const { app, page } = await askPermission();
    await card(page)
      .getByRole('button', { name: /^Allow/ })
      .click();

    await expect(stream(page).getByText('finished after approval')).toBeVisible();
    await expect(statusDot(page)).toHaveClass(/done/);
    const [response] = responses(harness);
    expect(response).toMatchObject({
      behavior: 'allow',
      updatedInput: { command: 'mkdir dir-one' },
    });
    expect(response).not.toHaveProperty('updatedPermissions');
    await app.close();
  });

  test('always allow sends only the rule, never a mode change', async () => {
    const { app, page } = await askPermission();
    await card(page)
      .getByRole('button', { name: /Always allow/ })
      .click();

    await expect(stream(page).getByText('finished after approval')).toBeVisible();
    const updates = responses(harness)[0]?.['updatedPermissions'] as { type: string }[];
    expect(updates.map((update) => update.type)).toEqual(['addRules']);
    await app.close();
  });

  test('deny passes the comment to the agent', async () => {
    const { app, page } = await askPermission();
    await expect(card(page).getByRole('textbox')).toBeHidden();
    await card(page).getByRole('button', { name: 'Deny with comment' }).click();
    await card(page).getByRole('textbox').fill('use another folder');
    await card(page).getByRole('button', { name: 'Send denial' }).click();

    await expect(stream(page).getByText('agent saw: use another folder')).toBeVisible();
    expect(responses(harness)[0]).toEqual({ behavior: 'deny', message: 'use another folder' });
    await app.close();
  });

  test('keys answer outside text fields only', async () => {
    const { app, page } = await askPermission();

    await page.getByRole('textbox', { name: 'Message to agent' }).focus();
    await page.keyboard.press('KeyY');
    await expect(page.getByRole('textbox', { name: 'Message to agent' })).toHaveValue('y');
    expect(responses(harness)).toEqual([]);

    await page.getByRole('textbox', { name: 'Message to agent' }).blur();
    await page.keyboard.press('KeyN');
    await expect(stream(page).getByText('agent saw:')).toBeVisible();
    expect(responses(harness)[0]).toMatchObject({ behavior: 'deny' });
    await app.close();
  });

  test('Y approves from the keyboard', async () => {
    const { app, page } = await askPermission();
    await page.getByRole('textbox', { name: 'Message to agent' }).press('Escape');
    await page.keyboard.press('KeyY');
    await expect(stream(page).getByText('finished after approval')).toBeVisible();
    await app.close();
  });

  test('Stop withdraws an open request', async () => {
    const { app, page } = await askPermission();
    await page.getByRole('button', { name: 'Stop' }).click();

    await expect(stream(page).getByText('No longer needed')).toBeVisible();
    await expect(stream(page).getByText('Stopped')).toBeVisible();
    expect(responses(harness)).toEqual([]);
    await app.close();
  });
});

test('asks the agent question with options', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'question' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'ask me');
  const card = page.getByRole('region', { name: 'Which color?' });
  await expect(card.getByRole('button', { name: 'Answer' })).toBeDisabled();
  await card.getByRole('radio', { name: 'Blue' }).check();
  await card.getByRole('button', { name: 'Answer' }).click();

  await expect(stream(page).getByText('Answered')).toBeVisible();
  expect(responses(harness)[0]).toMatchObject({
    updatedInput: { answers: { 'Which color?': 'Blue' } },
  });
  await app.close();
});

test('shows the plan for approval', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'plan' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'plan this');
  await expect(stream(page).getByRole('heading', { name: 'The plan' })).toBeVisible();
  await page.getByRole('button', { name: /Approve plan/ }).click();
  await expect(stream(page).getByText('finished after approval')).toBeVisible();
  await app.close();
});

test('starts with the chosen mode and model', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
  const errors = trackPageErrors(page);

  await page.getByRole('button', { name: 'Model' }).click();
  await page.getByRole('menuitem', { name: 'sonnet' }).click();
  await page.getByRole('button', { name: 'Permission mode' }).click();
  await page.getByRole('menuitem', { name: /^Accept edits/ }).click();
  await send(page, 'ping');
  await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();

  const spawn = claudeLog(harness).find((entry) => entry['event'] === 'spawn');
  expect(spawn?.['args']).toEqual(
    expect.arrayContaining(['--permission-mode', 'acceptEdits', '--model', 'sonnet']),
  );
  expect(errors).toEqual([]);
  await app.close();
});

test('changes mode and model during a session and follows the CLI', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
  await send(page, 'ping');
  await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();

  await page.getByRole('button', { name: 'Permission mode' }).click();
  await page.getByRole('menuitem', { name: /^Plan/ }).click();
  await page.getByRole('button', { name: 'Model' }).click();
  await page.getByRole('menuitem', { name: 'opus' }).click();
  await page.getByRole('button', { name: 'Model' }).click();
  await page.getByRole('menuitem', { name: /^Claude Code default/ }).click();

  await expect
    .poll(() => controls(harness))
    .toEqual([
      { subtype: 'set_permission_mode', mode: 'plan' },
      { subtype: 'set_model', model: 'opus' },
      { subtype: 'set_model' },
    ]);
  await expect(page.getByRole('button', { name: 'Permission mode' })).toContainText('Accept edits');
  await app.close();
});

test('marks the tool call that waits and previews the change', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'write-request' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'write it');
  await expect(stream(page).getByRole('button', { name: /Write.*Waiting for you/ })).toBeVisible();

  const card = page.getByRole('region', { name: 'Allow Write?' });
  await expect(card.getByText('new file content')).toBeVisible();
  await expect(card.getByRole('button', { name: /Always allow/ })).toBeHidden();
  await expect(card.getByText('press Esc first, then Y, N.')).toBeVisible();
  await expect(card.getByText('note.txt', { exact: true })).toBeHidden();
  await app.close();
});

test('shows the real model behind the default choice', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
  const model = page.getByRole('button', { name: 'Model' });

  await expect(model).toHaveText('Claude Code default');
  await send(page, 'ping');
  await expect(model).toContainText('Claude Code default · sonnet-5-5');

  await model.click();
  await expect(page.getByRole('menuitem', { name: /^Claude Code default/ })).toHaveAttribute(
    'data-selected',
    'true',
  );
  await expect(
    page.getByRole('menuitem', { name: /^Claude Code default/ }).locator('svg'),
  ).toBeVisible();
  await app.close();
});
