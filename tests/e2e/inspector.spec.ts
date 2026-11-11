import { expect, test, type Page } from '@playwright/test';
import { createHarness, launch, openTrusted, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

async function open(mode: string) {
  const app = await launch(harness, { env: { FAKE_CLAUDE_MODE: mode } });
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

test('context grows while the agent is still working', async () => {
  const { app, page } = await open('working');
  await expect(context(page)).toContainText('Appears after the first message');

  await send(page, 'first');
  await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible();
  await expect(context(page)).toContainText('20%');
  await expect(context(page)).toContainText('40K / 200K · $0.25');
  await expect(inspector(page)).toContainText('test-1 · from project');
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

  await context(page).getByRole('button', { name: 'Compact' }).click();
  await expect(page.getByRole('log').getByText('Context compacted')).toBeVisible();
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
  await expect(inspector(page)).toContainText('test-2 · switched automatically');
  await expect(page.getByRole('button', { name: 'Stop' })).toBeHidden();
  await send(page, 'second');
  await expect(inspector(page)).toContainText('test-1 · from project');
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
