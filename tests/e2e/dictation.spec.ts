import { expect, test } from '@playwright/test';
import { createHarness, launch, openTrusted, type Harness } from './support/app';

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

async function open() {
  const app = await launch(harness);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  return { app, page };
}

test('the mic button starts the macOS dictation in the prompt and keeps the focus there', async () => {
  test.skip(process.platform !== 'darwin', 'system dictation is macOS only (D-152)');
  const { app, page } = await open();
  // The real action would open the system dictation; record it instead.
  await app.evaluate(({ Menu }) => {
    const sent: string[] = [];
    (globalThis as { dictationActions?: string[] }).dictationActions = sent;
    Menu.sendActionToFirstResponder = (action: string) => void sent.push(action);
  });

  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('fix the test in ');
  await page.getByRole('button', { name: 'Dictate' }).click();

  await expect
    .poll(() =>
      app.evaluate(() => (globalThis as { dictationActions?: string[] }).dictationActions),
    )
    .toEqual(['startDictation:']);
  await expect(prompt).toBeFocused();
  await expect(prompt).toHaveValue('fix the test in ');
});

test('there is no mic button where the OS has no dictation to start', async () => {
  test.skip(process.platform === 'darwin', 'macOS has the button');
  const { page } = await open();
  await expect(page.getByRole('textbox', { name: 'Message to agent' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dictate' })).toHaveCount(0);
});
