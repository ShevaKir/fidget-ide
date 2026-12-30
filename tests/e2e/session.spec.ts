import { expect, test, type Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import {
  claudeLog,
  createHarness,
  launch,
  openFromLauncher,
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
    .filter((entry) => entry['event'] === 'message')
    .map((entry) => entry['message'] as Record<string, never> | undefined)
    .filter((message) => message?.['type'] === 'control_request')
    .map((message) => message?.['request'] as unknown as Record<string, unknown>);
}

async function newSession(page: Page) {
  await page.getByRole('button', { name: 'New session', exact: true }).click();
  await page.getByRole('button', { name: 'Start' }).click();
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

test.describe('Remote Control', () => {
  const remoteRequests = (harness: Harness) =>
    controls(harness).filter((request) => request['subtype'] === 'remote_control');
  const toggle = (page: Page) => page.getByRole('button', { name: 'Remote Control', exact: true });

  test('turns on before the first message, links to claude.ai and turns off', async () => {
    const app = await launch(harness);
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

    // An empty session has it too: the first message may come from the phone.
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Open on claude.ai' })).toBeVisible();
    expect(remoteRequests(harness)).toEqual([{ subtype: 'remote_control', enabled: true }]);
    // The Sessions window marks it.
    await expect(
      page.getByRole('region', { name: 'Sessions' }).getByRole('img', { name: 'Remote Control' }),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Copy the session link' }).click();
    await expect
      .poll(() => app.evaluate(({ clipboard }) => clipboard.readText()))
      .toBe('https://claude.ai/code/session_test');

    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('button', { name: 'Open on claude.ai' })).toBeHidden();
    await expect
      .poll(() => remoteRequests(harness).at(-1))
      .toEqual({
        subtype: 'remote_control',
        enabled: false,
      });
    await app.close();
  });

  test('typed /remote-control turns it on instead of going to the agent', async () => {
    const app = await launch(harness);
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

    await send(page, '/remote-control');
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('textbox', { name: 'Message to agent' })).toHaveValue('');
    await expect(stream(page).getByText('/remote-control')).toHaveCount(0);
    expect(
      claudeLog(harness).some(
        (entry) => (entry['message'] as { type?: string } | undefined)?.type === 'user',
      ),
    ).toBe(false);
    await app.close();
  });

  test('says why it could not start', async () => {
    const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'remote-refused' } });
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
    // A hint opens only after the pointer left the button it clicked; a real pointer sends
    // many moves on the way, and hints wait 2 s.
    const box = await toggle(page).boundingBox();
    if (!box) throw new Error('No Remote Control button');
    await page.mouse.move(box.x - 200, box.y + 200, { steps: 4 });
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
    await expect(
      page.getByRole('tooltip').getByText(/Remote Control is not enabled for this account/),
    ).toBeVisible({ timeout: 10_000 });
    await app.close();
  });
});

test('a right click on a link opens it in a chosen browser or copies it', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'markdown' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
  const browserLog = path.join(harness.root, 'browser.log');

  await send(page, 'markdown');
  // Not on a link: no menu.
  await stream(page).getByRole('heading', { name: 'Result' }).click({ button: 'right' });
  await expect(page.getByRole('menu')).toBeHidden();

  const link = stream(page).getByRole('link', { name: 'the docs' });
  await link.click({ button: 'right' });
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toHaveText([
    'Open link',
    'Open in Other Browser',
    'Open in Test Browser',
    'Copy link',
  ]);
  await menu.getByRole('menuitem', { name: 'Open in Test Browser' }).click();
  await expect
    .poll(() => (existsSync(browserLog) ? readFileSync(browserLog, 'utf8') : ''))
    .toBe('https://example.com/docs\n');

  await link.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Copy link' }).click();
  await expect
    .poll(() => app.evaluate(({ clipboard }) => clipboard.readText()))
    .toBe('https://example.com/docs');

  // Only web pages go to a chosen browser.
  await expect(
    page.evaluate(() => window.fidget.openInBrowser('Test Browser', 'file:///etc/passwd')),
  ).rejects.toThrow(/Only http and https/);
  await app.close();
});

test('copies a code block, Markdown ones as raw Markdown', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'markdown' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
  const clipboard = () => app.evaluate(({ clipboard }) => clipboard.readText());

  await send(page, 'markdown');
  await expect(stream(page).getByRole('heading', { name: 'Result' })).toBeVisible();
  // Only code blocks have one, not the answer as a whole.
  const copy = stream(page).getByRole('button', { name: 'Copy code' });
  await expect(copy).toHaveCount(2);

  await stream(page).locator('pre').first().hover();
  await copy.first().click();
  await expect.poll(clipboard).toBe('const answer: number = 42;');
  await expect(stream(page).getByRole('button', { name: 'Copied' })).toHaveCount(1);

  await stream(page).locator('pre').nth(1).hover();
  await stream(page).getByRole('button', { name: 'Copy code' }).last().click();
  await expect.poll(clipboard).toBe('## Notes\n\n- **one**');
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

test('the Send button sends the draft, and during the turn shows only for a new message', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'hang' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  const sendButton = page.getByRole('button', { name: 'Send', exact: true });

  await expect(sendButton).toBeDisabled();
  await prompt.fill('long task');
  await sendButton.click();

  await expect(stream(page).getByText('long task')).toBeVisible();
  await expect(prompt).toHaveValue('');
  await expect(prompt).toBeFocused();
  await expect(sendButton).toBeHidden();
  await expect(stream(page).getByText('working on it')).toBeVisible();

  // A message typed during the turn brings Send back; it goes to the queue (D-177).
  const stopButton = page.getByRole('button', { name: 'Stop' });
  await prompt.fill('and then this');
  await expect(stopButton).toBeVisible();
  await sendButton.click();
  const queue = page.getByRole('list', { name: 'Next in queue:' });
  await expect(queue.getByText('and then this')).toBeVisible();
  await expect(sendButton).toBeHidden();
  // Left there, it would start the next turn right after Stop.
  await queue.getByRole('button', { name: 'Remove from queue' }).click();

  await stopButton.click();
  await expect(stream(page).getByText('Stopped')).toBeVisible();
  await expect(sendButton).toBeVisible();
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

test('draws its own scroll bars instead of the system ones', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
  // The system bar is 0 px as an overlay or about 15 px with a track, depending on macOS settings.
  const width = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.overflow = 'scroll';
    probe.style.width = '100px';
    document.body.append(probe);
    const result = probe.offsetWidth - probe.clientWidth;
    probe.remove();
    return result;
  });
  expect(width).toBe(8);
  await app.close();
});

test('keeps a long stream light and does not fight manual scrolling', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'long' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'long output');
  // 3000 events take a few seconds on a slow CI runner; the test is about what stays rendered.
  await expect(stream(page).getByText('line 2999')).toBeVisible({ timeout: 20_000 });
  expect(await stream(page).locator('[data-index]').count()).toBeLessThan(100);

  const scroller = page.locator('[role=log]').locator('..');
  await scroller.evaluate((element) => {
    element.scrollTop = 0;
  });
  await page.waitForTimeout(150);
  await expect(stream(page).getByText('line 0', { exact: true })).toBeVisible();
  await app.close();
});

test('keeps rows apart when one message thinks twice', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'thinking' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

  await send(page, 'think');
  await expect(stream(page).getByText('all steps done')).toBeVisible();
  // Every rendered row stands for its own item and starts where the one above ends.
  await expect
    .poll(() =>
      stream(page).evaluate((element) => {
        const rows = [...element.querySelectorAll('[data-index]')]
          .map((row) => ({
            index: Number(row.getAttribute('data-index')),
            top: row.getBoundingClientRect().top,
            bottom: row.getBoundingClientRect().bottom,
          }))
          .sort((a, b) => a.index - b.index);
        return rows.filter((row, position) => {
          const above = rows[position - 1];
          return above && (above.index === row.index || Math.abs(row.top - above.bottom) > 1);
        }).length;
      }),
    )
    .toBe(0);
  await page.screenshot({ path: test.info().outputPath('thinking.png') });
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

test('remembers the mode for the project and gives it to every session', async () => {
  const folder = harness.folder('a');
  const first = await launch(harness);
  const page = await openTrusted(first, await first.firstWindow(), folder);
  await send(page, 'ping');
  await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'New session', exact: true }).click();
  await page.getByRole('button', { name: 'Permission mode' }).click();
  await page.getByRole('menuitem', { name: /^Accept edits/ }).click();
  // The session already running switches too.
  await expect
    .poll(() => controls(harness))
    .toEqual([{ subtype: 'set_permission_mode', mode: 'acceptEdits' }]);
  await first.close();

  // Trusted already, so the project opens without asking.
  const app = await launch(harness);
  const next = await openFromLauncher(app, await app.firstWindow(), folder);
  await expect(next.getByRole('button', { name: 'Permission mode' })).toContainText('Accept edits');
  await send(next, 'ping');
  await expect(stream(next).getByText('pong', { exact: false })).toBeVisible();
  const spawn = claudeLog(harness)
    .filter((entry) => entry['event'] === 'spawn')
    .at(-1);
  expect(spawn?.['args']).toEqual(expect.arrayContaining(['--permission-mode', 'acceptEdits']));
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
  // The fake settings name another model, so the answer counts as a switch.
  await expect(model).toContainText('sonnet-5-5 · switched automatically');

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

test.describe('several sessions', () => {
  const tabs = (page: Page) => page.getByRole('tab');

  test('run side by side and keep separate streams', async () => {
    const app = await launch(harness);
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

    await send(page, 'first task');
    await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();
    await newSession(page);
    await send(page, 'second task');
    await expect(stream(page).getByText('second task')).toBeVisible();
    await expect(stream(page).getByText('first task')).toBeHidden();

    await tabs(page).filter({ hasText: 'first task' }).click();
    await expect(stream(page).getByText('first task')).toBeVisible();

    await expect
      .poll(() => claudeLog(harness).filter((entry) => entry['event'] === 'spawn').length)
      .toBe(2);
    await app.close();
  });

  test('a request in another session does not enter the current stream', async () => {
    const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'permission' } });
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

    await send(page, 'needs approval');
    await expect(page.getByRole('region', { name: 'Allow Bash?' })).toBeVisible();

    await newSession(page);
    await expect(page.getByRole('region', { name: 'Allow Bash?' })).toBeHidden();

    const queue = page.getByRole('button', { name: '1 waiting for you' });
    await expect(queue).toBeVisible();
    await queue.click();
    await expect(page.getByRole('region', { name: 'Allow Bash?' })).toBeVisible();

    await page.keyboard.press('Control+Tab');
    await page
      .getByRole('region', { name: 'Allow Bash?' })
      .getByRole('button', { name: /^Allow/ })
      .click();
    await expect(queue).toBeHidden();
    await app.close();
  });

  test('closing a tab keeps a running session in the list', async () => {
    const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'hang' } });
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));

    await send(page, 'long task');
    await expect(stream(page).getByText('working on it')).toBeVisible();
    await tabs(page).filter({ hasText: 'long task' }).hover();
    await page.getByRole('button', { name: 'Close', exact: true }).click();

    await expect(page.getByText('No open sessions.')).toBeVisible();
    const row = page
      .getByRole('region', { name: 'Sessions' })
      .getByRole('button', { name: /long task/ });
    await expect(row).toContainText('Running');
    await row.click();
    await expect(stream(page).getByText('working on it')).toBeVisible();
    expect(claudeLog(harness).some((entry) => entry['event'] === 'sigterm')).toBe(false);
    await app.close();
  });

  test('closes a finished session without asking', async () => {
    const app = await launch(harness);
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
    await send(page, 'short task');
    await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();

    const list = page.getByRole('region', { name: 'Sessions' });
    await list.getByText('short task').hover();
    await list.getByRole('button', { name: 'Close session' }).click();

    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(list.getByText('short task')).toBeHidden();
    await expect(page.getByText('No open sessions.')).toBeVisible();
    await app.close();
  });

  test('asks before closing a working session and then stops it', async () => {
    const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'hang' } });
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
    await send(page, 'long task');
    await expect(stream(page).getByText('working on it')).toBeVisible();

    const list = page.getByRole('region', { name: 'Sessions' });
    await list.getByText('long task').hover();
    await list.getByRole('button', { name: 'Close session' }).click();
    await page.getByRole('button', { name: 'Stop and close' }).click();

    await expect
      .poll(() => claudeLog(harness).some((entry) => entry['event'] === 'sigterm'))
      .toBe(true);
    await app.close();
  });

  test('long tab titles are cut, show in a tooltip and add no scrollbars', async () => {
    const app = await launch(harness);
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
    const title = 'A very long first message that certainly does not fit into a tab';
    await send(page, title);
    await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();

    const tab = tabs(page).filter({ hasText: title });
    expect((await tab.boundingBox())?.width).toBeLessThanOrEqual(220);

    await tab.focus();
    await expect(page.getByRole('tooltip').getByText(title)).toBeAttached();

    const list = page.getByRole('tablist', { name: 'Open tabs' });
    const overflow = await list.evaluate((element) => ({
      vertical: element.scrollHeight > element.clientHeight,
      bar: (element as HTMLElement).offsetHeight > element.clientHeight + 1,
    }));
    expect(overflow).toEqual({ vertical: false, bar: false });
    await app.close();
  });

  test('renames a session', async () => {
    const app = await launch(harness);
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
    await send(page, 'old name');
    await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();

    const list = page.getByRole('region', { name: 'Sessions' });
    await list.getByText('old name').hover();
    await list.getByRole('button', { name: 'Rename session' }).click();
    await list.getByRole('textbox', { name: 'Session name' }).fill('new name');
    await page.keyboard.press('Enter');

    await expect(tabs(page).filter({ hasText: 'new name' })).toBeVisible();
    await app.close();
  });
});

test.describe('history', () => {
  const id = '11111111-2222-4333-8444-555555555555';

  function writeHistory(folder: string, projects: string, question = 'Old question') {
    const directory = path.join(projects, folder.replace(/[^a-zA-Z0-9]/g, '-'));
    mkdirSync(directory, { recursive: true });
    const lines = [
      { type: 'user', cwd: folder, uuid: 'u1', message: { role: 'user', content: question } },
      { type: 'assistant', message: { id: 'a1', content: [{ type: 'text', text: 'Old answer' }] } },
    ];
    writeFileSync(
      path.join(directory, `${id}.jsonl`),
      lines.map((line) => JSON.stringify(line)).join('\n'),
    );
  }

  test('deletes a past session after confirmation', async () => {
    const folder = harness.folder('a');
    const projects = harness.folder('claude-projects');
    writeHistory(folder, projects);
    const file = path.join(projects, folder.replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`);

    const app = await launch(harness, { env: { FIDGET_CLAUDE_PROJECTS: projects } });
    const page = await openTrusted(app, await app.firstWindow(), folder);

    await page.getByText('Old question').hover();
    await page.getByRole('button', { name: 'Delete session' }).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    expect(existsSync(file)).toBe(true);

    await page.getByText('Old question').hover();
    await page.getByRole('button', { name: 'Delete session' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();

    await expect(page.getByText('Old question')).toBeHidden();
    await expect.poll(() => existsSync(file)).toBe(false);
    await app.close();
  });

  test('a hovered row keeps its highlight and its text clears the actions', async () => {
    const folder = harness.folder('a');
    const projects = harness.folder('claude-projects');
    writeHistory(folder, projects, 'A very long question '.repeat(5));

    const app = await launch(harness, { env: { FIDGET_CLAUDE_PROJECTS: projects } });
    const page = await openTrusted(app, await app.firstWindow(), folder);
    const title = page.getByText('A very long question', { exact: false }).first();
    const button = page.getByRole('button', { name: 'Delete session' });
    const row = button.locator('../..');

    // Keyboard focus uses the same styles as hover, which is unreliable in parallel test windows.
    await page.getByRole('button', { name: /A very long question/ }).focus();
    const titleBox = await title.boundingBox();
    const buttonBox = await button.boundingBox();
    expect((titleBox?.x ?? 0) + (titleBox?.width ?? 0)).toBeLessThanOrEqual(buttonBox?.x ?? 0);

    const rowColor = () => row.evaluate((element) => getComputedStyle(element).backgroundColor);
    const onTitle = await rowColor();
    await button.focus();
    expect(await rowColor()).toBe(onTitle);
    expect(onTitle).not.toBe('rgba(0, 0, 0, 0)');
    await app.close();
  });

  test('reopens a past session and resumes it', async () => {
    const folder = harness.folder('a');
    const projects = harness.folder('claude-projects');
    writeHistory(folder, projects);

    const app = await launch(harness, { env: { FIDGET_CLAUDE_PROJECTS: projects } });
    const page = await openTrusted(app, await app.firstWindow(), folder);

    await page.getByRole('button', { name: /Old question/ }).click();
    await expect(stream(page).getByText('Old answer')).toBeVisible();

    await send(page, 'follow up');
    await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();

    const spawn = claudeLog(harness).find((entry) => entry['event'] === 'spawn');
    expect(spawn?.['args']).toEqual(expect.arrayContaining(['--resume', id]));
    await app.close();
  });

  test('blocks a session running in a terminal until it exits there', async () => {
    const folder = harness.folder('a');
    const projects = harness.folder('claude-projects');
    const sessions = harness.folder('claude-sessions');
    writeHistory(folder, projects);
    // Stands in for `claude` in a terminal: the CLI writes `<pid>.json` and deletes it on exit.
    const terminal = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']);
    const file = path.join(sessions, `${terminal.pid}.json`);
    writeFileSync(
      file,
      JSON.stringify({ pid: terminal.pid, sessionId: id, cwd: folder, status: 'busy' }),
    );

    const app = await launch(harness, {
      env: { FIDGET_CLAUDE_PROJECTS: projects, FIDGET_CLAUDE_SESSIONS: sessions },
    });
    const page = await openTrusted(app, await app.firstWindow(), folder);
    const history = page.getByRole('button', { name: /Old question/ });
    await expect(history).toContainText('Working in terminal');

    await history.click();
    const notice = page.getByRole('status').filter({ hasText: 'open in a terminal' });
    await expect(notice).toBeVisible();
    await send(page, 'follow up');
    await expect(page.getByRole('textbox', { name: 'Message to agent' })).toHaveValue('follow up');
    expect(claudeLog(harness).some((entry) => entry['event'] === 'spawn')).toBe(false);

    terminal.kill();
    rmSync(file);
    await expect(notice).toBeHidden();
    await page.getByRole('textbox', { name: 'Message to agent' }).press('Enter');
    await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();
    const started = claudeLog(harness).find((entry) => entry['event'] === 'spawn');
    expect(started?.['args']).toEqual(expect.arrayContaining(['--resume', id]));
    await app.close();
  });

  test('a crashed terminal session does not block', async () => {
    const folder = harness.folder('a');
    const projects = harness.folder('claude-projects');
    const sessions = harness.folder('claude-sessions');
    writeHistory(folder, projects);
    const gone = spawn(process.execPath, ['-e', '']);
    await new Promise((resolve) => gone.on('exit', resolve));
    writeFileSync(
      path.join(sessions, `${gone.pid}.json`),
      JSON.stringify({ pid: gone.pid, sessionId: id, cwd: folder, status: 'busy' }),
    );

    const app = await launch(harness, {
      env: { FIDGET_CLAUDE_PROJECTS: projects, FIDGET_CLAUDE_SESSIONS: sessions },
    });
    const page = await openTrusted(app, await app.firstWindow(), folder);
    await page.getByRole('button', { name: /Old question/ }).click();
    await send(page, 'follow up');
    await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();
    await app.close();
  });
});

test('the prompt box keeps its height when Stop appears', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'hang' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
  const box = page.getByRole('textbox', { name: 'Message to agent' }).locator('..');
  const before = await box.boundingBox();

  await send(page, 'long task');
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();

  expect((await box.boundingBox())?.height).toBe(before?.height);
  await app.close();
});

test.describe('prompt', () => {
  const box = (page: Page) => page.getByRole('textbox', { name: 'Message to agent' });
  const png =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  test('recalls earlier prompts with the arrow keys', async () => {
    const app = await launch(harness);
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
    await send(page, 'earlier prompt');
    await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();

    await box(page).press('ArrowUp');
    await expect(box(page)).toHaveValue('earlier prompt');
    await box(page).press('ArrowDown');
    await expect(box(page)).toHaveValue('');
    await app.close();
  });

  test('mentions a project file', async () => {
    const folder = harness.folder('a');
    writeFileSync(path.join(folder, 'notes.md'), 'x');
    const app = await launch(harness);
    const page = await openTrusted(app, await app.firstWindow(), folder);

    await box(page).pressSequentially('see @not');
    await expect(page.getByRole('option', { name: '@notes.md' })).toBeVisible();
    await box(page).press('Enter');
    await expect(box(page)).toHaveValue('see @notes.md ');
    await expect(page.getByRole('listbox')).toBeHidden();
    await app.close();
  });

  test('completes slash commands from the session', async () => {
    const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'commands' } });
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
    await send(page, 'ping');
    await expect(stream(page).getByText('ready')).toBeVisible();

    await box(page).pressSequentially('/rev');
    await page.getByRole('option', { name: '/review' }).click();
    await expect(box(page)).toHaveValue('/review ');
    await app.close();
  });

  test('sends an attached image and rejects other files', async () => {
    const app = await launch(harness);
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
    const errors = trackPageErrors(page);
    const input = page.locator('input[type=file]');

    await input.setInputFiles({
      name: 'a.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('x'),
    });
    await expect(page.getByText('Only PNG, JPEG')).toBeVisible();

    await input.setInputFiles({
      name: 'a.png',
      mimeType: 'image/png',
      buffer: Buffer.from(png, 'base64'),
    });
    await expect(page.getByRole('img', { name: 'Attached image' })).toBeVisible();
    const viewer = page.getByRole('dialog', { name: 'Attached image' });
    await page.getByRole('button', { name: 'Open the image' }).click();
    await expect(viewer.locator('img')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(viewer).toBeHidden();

    await send(page, 'what is this');
    await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();
    await expect(stream(page).locator('img')).toHaveCount(1);
    await stream(page).getByRole('button', { name: 'Open the image' }).click();
    await expect(viewer.locator('img')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('viewer.png') });
    await viewer.getByRole('button', { name: 'Close' }).click();
    await expect(viewer).toBeHidden();

    const message = claudeLog(harness).find((entry) => entry['event'] === 'message');
    const content = (message?.['message'] as unknown as { message: { content: unknown[] } }).message
      .content;
    expect(content).toEqual([
      { type: 'text', text: 'what is this' },
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png } },
    ]);
    expect(errors).toEqual([]);
    await app.close();
  });

  test('converts a HEIC photo and a too large PNG, rejects other formats (D-166)', async () => {
    const app = await launch(harness);
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
    const errors = trackPageErrors(page);
    const input = page.locator('input[type=file]');
    const attached = page.getByRole('img', { name: 'Attached image' });

    await input.setInputFiles({
      name: 'photo.tiff',
      mimeType: 'image/tiff',
      buffer: Buffer.from('x'),
    });
    await expect(page.getByText('Only PNG, JPEG, GIF, WebP and HEIC')).toBeVisible();

    // macOS may report no type for .heic, so the name decides; main checks the bytes.
    await input.setInputFiles({
      name: 'IMG_0001.HEIC',
      mimeType: '',
      buffer: readFileSync(path.join(import.meta.dirname, '../fixtures/images/gradient.heic')),
    });
    await expect(attached).toHaveCount(1);
    await expect(page.getByText('Only PNG, JPEG')).toBeHidden();

    await input.setInputFiles({
      name: 'noise.png',
      mimeType: 'image/png',
      buffer: noisePng(2000, 1000),
    });
    await expect(attached).toHaveCount(2);

    await input.setInputFiles({
      name: 'broken.heic',
      mimeType: 'image/heic',
      buffer: Buffer.from('not a picture at all'),
    });
    await expect(page.getByText('Could not convert the image.')).toBeVisible();
    await expect(attached).toHaveCount(2);

    await send(page, 'what is this');
    await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();
    const message = claudeLog(harness).find((entry) => entry['event'] === 'message');
    const content = (message?.['message'] as unknown as { message: { content: unknown[] } }).message
      .content as { type: string; source?: { media_type: string; data: string } }[];
    const images = content.filter((part) => part.type === 'image').map((part) => part.source);
    expect(images.map((image) => image?.media_type)).toEqual(['image/jpeg', 'image/png']);
    for (const image of images) {
      expect(Buffer.from(image?.data ?? '', 'base64').length).toBeLessThanOrEqual(5 * 1024 * 1024);
    }
    // The 2000 px PNG is scaled to the 1568 px Claude works with.
    expect(Buffer.from(images[1]?.data ?? '', 'base64').readUInt32BE(16)).toBe(1568);
    expect(errors).toEqual([]);
    await app.close();
  });

  test('queues tasks while the agent works', async () => {
    const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'slow' } });
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
    const queue = page.getByRole('list', { name: 'Next in queue:' });

    await send(page, 'first');
    await send(page, 'second');
    await send(page, 'third');
    await send(page, 'to remove');
    await expect(queue.getByRole('listitem')).toHaveCount(3);

    await queue
      .getByRole('listitem')
      .filter({ hasText: 'to remove' })
      .getByRole('button', {
        name: 'Remove from queue',
      })
      .click();

    await expect(queue).toBeHidden({ timeout: 10_000 });
    await expect
      .poll(() =>
        claudeLog(harness)
          .filter((entry) => entry['event'] === 'message')
          .map(
            (entry) =>
              (entry['message'] as unknown as { message: { content: string } }).message.content,
          ),
      )
      .toEqual(['first', 'second', 'third']);
    await app.close();
  });

  test('sends a queued task into the running turn', async () => {
    const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'send-now' } });
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
    const queue = page.getByRole('list', { name: 'Next in queue:' });

    await send(page, 'build it');
    await send(page, 'later');
    await send(page, 'also run the tests');
    const chip = queue.getByRole('listitem').filter({ hasText: 'also run the tests' });
    await chip.getByRole('button', { name: 'Send now' }).click();

    // Sent, not yet read: no actions left on it, the rest of the queue stays.
    await expect(chip.getByRole('button')).toHaveCount(0);
    await expect(queue.getByRole('listitem').filter({ hasText: 'later' })).toBeVisible();

    await expect(stream(page).getByText('agent read: also run the tests')).toBeVisible();
    await expect(chip).toBeHidden();
    // The turn ended, so the rest of the queue goes on as usual.
    await expect(queue).toBeHidden();
    const users = stream(page).locator('[data-kind="user"]');
    await expect(users).toHaveText(['build it', 'also run the tests', 'later']);

    const sent = claudeLog(harness)
      .filter((entry) => entry['event'] === 'message')
      .map((entry) => entry['message'] as unknown as Record<string, unknown>);
    expect(sent[1]).toMatchObject({ priority: 'next', uuid: expect.any(String) });
    await app.close();
  });

  test('the new session dialog starts with the chosen options', async () => {
    const app = await launch(harness);
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
    await page.getByRole('button', { name: 'New session', exact: true }).click();

    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Model' }).click();
    await page.getByRole('menuitem', { name: /^haiku/ }).click();
    await dialog.getByRole('textbox').fill('from the dialog');
    await dialog.getByRole('button', { name: 'Start' }).click();

    await expect(stream(page).getByText('from the dialog')).toBeVisible();
    await expect
      .poll(() => claudeLog(harness).find((entry) => entry['event'] === 'spawn')?.['args'])
      .toEqual(expect.arrayContaining(['--model', 'haiku']));
    await app.close();
  });

  test('cancelling the dialog leaves no session behind', async () => {
    const app = await launch(harness);
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
    await page.getByRole('button', { name: 'New session', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

    await expect(page.getByRole('tab')).toHaveCount(1);
    await expect(
      page.getByRole('region', { name: 'Sessions' }).getByRole('button', { name: /New session/ }),
    ).toHaveCount(1);
    await app.close();
  });
});

test.describe('activity line', () => {
  const activity = (page: Page) => page.getByRole('status');

  test('says what the agent is doing and how long it has been working', async () => {
    const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'working' } });
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
    await expect(activity(page)).toBeHidden();
    await send(page, 'long task');

    await expect(activity(page)).toContainText('Running sleep 60');
    await expect(activity(page)).toContainText(/\d+ s/);
    await expect(activity(page)).toContainText(/[1-9] s/, { timeout: 5_000 });
    await app.close();
  });

  test('lines up with the prompt in a wide window', async () => {
    const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'working' } });
    await app.evaluate(({ BrowserWindow }) => {
      for (const window of BrowserWindow.getAllWindows()) window.setSize(1800, 900);
    });
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
    await send(page, 'long task');
    await expect(activity(page)).toContainText('Running sleep 60');

    const line = await activity(page).boundingBox();
    const dot = await activity(page).locator('span').first().boundingBox();
    const prompt = await page.getByRole('textbox', { name: 'Message to agent' }).boundingBox();
    if (!line || !dot || !prompt) throw new Error('activity line or prompt not laid out');
    // The line starts where the prompt starts, so it reads as part of the box.
    expect(Math.abs(dot.x - prompt.x)).toBeLessThanOrEqual(4);
    expect(prompt.y - (line.y + line.height)).toBeGreaterThanOrEqual(8);
    // The stream takes the whole work area, the prompt stays narrow and in the middle (D-145).
    const main = await page.getByRole('main').boundingBox();
    if (!main) throw new Error('work area not laid out');
    expect(prompt.width).toBeLessThanOrEqual(820);
    const left = prompt.x - main.x;
    const right = main.x + main.width - (prompt.x + prompt.width);
    expect(Math.abs(left - right)).toBeLessThanOrEqual(2);
    await app.close();
  });

  test('turns amber while waiting for an answer and disappears at the end', async () => {
    const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'permission' } });
    const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
    await send(page, 'make a folder');
    await expect(activity(page)).toContainText('Waiting for you');
    await page.getByRole('button', { name: 'Stop' }).click();
    await expect(activity(page)).toBeHidden();
    await app.close();
  });
});

test('nests subagent calls under the subagent and folds them when it ends', async () => {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'subagent' } });
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
  await send(page, 'explore');

  const calls = stream(page).getByRole('list', { name: 'Subagent calls' });
  await expect(stream(page).getByRole('button', { name: '2 calls' })).toBeVisible();
  await expect(calls.getByRole('listitem')).toHaveCount(1);
  await expect(calls).toContainText('a.txt');

  await expect(stream(page).getByText('subagent finished')).toBeVisible();
  await expect(calls).toBeHidden();
  await stream(page).getByRole('button', { name: '2 calls' }).click();
  await expect(calls.getByRole('listitem')).toHaveCount(2);
  await expect(page.getByRole('log').getByText('Bash', { exact: true })).toHaveCount(1);
  await app.close();
});

test.describe('subagents in the prompt', () => {
  test('offers agents with descriptions after @ and from the button', async () => {
    const folder = harness.folder('a');
    writeFileSync(path.join(folder, 'notes.md'), 'notes\n');
    const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'simple' } });
    const page = await openTrusted(app, await app.firstWindow(), folder);
    const prompt = page.getByRole('textbox', { name: 'Message to agent' });
    await page.getByRole('button', { name: 'Add a subagent' }).click();
    await expect(page.getByRole('menuitem', { name: /Subagents appear after/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await send(page, 'first');
    await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();

    await prompt.fill('ask @');
    const groups = page.getByRole('listbox', { name: 'Suggestions' });
    await expect(groups).toContainText('Agents');
    await expect(groups).toContainText('Files');
    await expect(groups.getByRole('option').filter({ hasText: '@agent-' })).toHaveCount(3);

    await prompt.fill('ask @file');
    const suggestions = page.getByRole('listbox', { name: 'Suggestions' });
    await expect(suggestions.getByRole('option').first()).toHaveText(
      '@agent-file-counterCounts files in a folder.',
    );
    await prompt.press('Enter');
    await expect(prompt).toHaveValue('ask @agent-file-counter ');

    await prompt.fill('');
    await page.getByRole('button', { name: 'Add a subagent' }).click();
    await page.getByRole('menuitem', { name: /^Explore/ }).click();
    await expect(prompt).toHaveValue('@agent-Explore ');
    await expect(prompt).toBeFocused();
    await app.close();
  });

  test('shows the subagent type in the stream and lists agents in Tools', async () => {
    const folder = harness.folder('a');
    const agentFile = path.join(folder, '.claude', 'agents', 'counter.md');
    mkdirSync(path.dirname(agentFile), { recursive: true });
    writeFileSync(agentFile, '---\nname: file-counter\ndescription: Counts files.\n---\nCount.\n');
    const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: 'subagent' } });
    const page = await openTrusted(app, await app.firstWindow(), folder);
    await send(page, 'explore');
    await expect(
      stream(page).getByRole('button', { name: /Subagent\s*Explore\s*List files/ }),
    ).toBeVisible();

    const tools = page
      .getByRole('region', { name: 'Agent overview' })
      .getByRole('region', { name: 'Tools' });
    await tools.getByRole('button', { name: 'Subagents · 3 · started 1' }).click();
    const list = tools.getByRole('list', { name: 'Subagents' });
    await expect(list).toContainText('StartedList filesExplore');
    await expect(list).toContainText('file-counterhaiku');
    await expect(list).toContainText('Counts files in a folder.');
    await expect(list.getByRole('button', { name: 'Project · 1' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    await expect(list.getByRole('button', { name: 'Built-in · 1' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await list.getByRole('button', { name: 'caveman · 1' }).click();
    await expect(list).toContainText('builder');

    const fileCounter = list.getByRole('listitem').filter({ hasText: 'file-counter' }).last();
    await fileCounter.getByRole('button', { name: 'Add to prompt' }).click();
    await expect(page.getByRole('textbox', { name: 'Message to agent' })).toHaveValue(
      '@agent-file-counter ',
    );
    await fileCounter.getByRole('button', { name: /^file-counter/ }).click();
    await expect(page.getByRole('textbox', { name: 'Text of counter.md' })).toBeVisible();
    await app.close();
  });
});

test('Start over opens a fresh session in the same tab and links the old one', async () => {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('a'));
  const startOver = page
    .getByRole('region', { name: 'Agent overview' })
    .getByRole('button', { name: 'Start over' });
  await expect(startOver).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Clear' })).toHaveCount(0);
  await send(page, 'first task');
  await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();

  await startOver.click();
  await expect(page.getByText('Ask the agent about this project.')).toBeVisible();
  await expect(page.getByText('Started over after “first task”')).toBeVisible();
  await expect(page.getByRole('tablist', { name: 'Open tabs' }).getByRole('tab')).toHaveCount(1);

  await send(page, 'second task');
  await expect(stream(page).getByText('pong', { exact: false })).toBeVisible();
  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('/clear');
  await prompt.press('Enter');
  await expect(page.getByText('Started over after “second task”')).toBeVisible();
  const sent = claudeLog(harness).filter((entry) => entry['event'] === 'message');
  expect(JSON.stringify(sent)).not.toContain('/clear');
  await app.close();
});

/** A PNG of random pixels: it does not compress, so 2000×1000 is about 6 MB. */
function noisePng(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let i = 0; i < rows.length; i++) rows[i] = (Math.random() * 256) | 0;
  for (let y = 0; y < height; y++) rows[y * (width * 3 + 1)] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 1 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
