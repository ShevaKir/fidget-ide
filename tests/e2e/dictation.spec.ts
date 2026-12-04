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

type DictationHooks = { dictationActions?: string[]; fidgetDictationShown?: () => boolean };

/** The real action would open the system dictation; record it and fake the system window. */
async function recordDictation(app: Awaited<ReturnType<typeof launch>>) {
  await app.evaluate(({ Menu }) => {
    const hooks = globalThis as DictationHooks;
    const sent: string[] = [];
    hooks.dictationActions = sent;
    hooks.fidgetDictationShown = () => false;
    Menu.sendActionToFirstResponder = (action: string) => void sent.push(action);
  });
  return {
    actions: () => app.evaluate(() => (globalThis as DictationHooks).dictationActions),
    showSystemWindow: (shown: boolean) =>
      app.evaluate((_electron, value) => {
        (globalThis as DictationHooks).fidgetDictationShown = () => value;
      }, shown),
  };
}

test('the mic button starts the macOS dictation in the prompt and keeps the focus there', async () => {
  test.skip(process.platform !== 'darwin', 'system dictation is macOS only (D-152)');
  const { app, page } = await open();
  const dictation = await recordDictation(app);
  await dictation.showSystemWindow(true);

  const prompt = page.getByRole('textbox', { name: 'Message to agent' });
  await prompt.fill('fix the test in ');
  await page.getByRole('button', { name: 'Dictate' }).click();

  await expect.poll(dictation.actions).toEqual(['startDictation:']);
  await expect(prompt).toBeFocused();
  await expect(prompt).toHaveValue('fix the test in ');
});

test('while dictating the mic is a stop button that ends the dictation', async () => {
  test.skip(process.platform !== 'darwin', 'system dictation is macOS only (D-154)');
  const { app, page } = await open();
  const dictation = await recordDictation(app);
  await dictation.showSystemWindow(true);

  await page.getByRole('button', { name: 'Dictate' }).click();
  const stop = page.getByRole('button', { name: 'Stop dictation' });
  await expect(stop).toBeVisible();
  // Still a stop button after the system window was seen a few times.
  await page.waitForTimeout(1200);
  await expect(stop).toBeVisible();

  await stop.click();
  // The stop takes the focus from the field for a moment instead of a second action.
  await expect(page.getByRole('button', { name: 'Dictate' })).toBeVisible();
  expect(await dictation.actions()).toEqual(['startDictation:']);
  await expect(page.getByRole('button', { name: 'Dictate' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Message to agent' })).toBeFocused();
});

test('the stop button turns back into the mic when the dictation ends by itself', async () => {
  test.skip(process.platform !== 'darwin', 'system dictation is macOS only (D-154)');
  const { app, page } = await open();
  const dictation = await recordDictation(app);
  await dictation.showSystemWindow(true);

  await page.getByRole('button', { name: 'Dictate' }).click();
  await expect(page.getByRole('button', { name: 'Stop dictation' })).toBeVisible();
  await page.waitForTimeout(700);
  // Esc, Fn or silence: the system window goes away.
  await dictation.showSystemWindow(false);
  await expect(page.getByRole('button', { name: 'Dictate' })).toBeVisible();
  expect(await dictation.actions()).toEqual(['startDictation:']);
});

test('the mic comes back when the system does not start the dictation', async () => {
  test.skip(process.platform !== 'darwin', 'system dictation is macOS only (D-154)');
  const { app, page } = await open();
  await recordDictation(app);

  await page.getByRole('button', { name: 'Dictate' }).click();
  await expect(page.getByRole('button', { name: 'Stop dictation' })).toBeVisible();
  // Dictation off in the system settings: macOS shows its own dialog and no window.
  await expect(page.getByRole('button', { name: 'Dictate' })).toBeVisible({ timeout: 6000 });
});

test('there is no mic button where the OS has no dictation to start', async () => {
  test.skip(process.platform === 'darwin', 'macOS has the button');
  const { page } = await open();
  await expect(page.getByRole('textbox', { name: 'Message to agent' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dictate' })).toHaveCount(0);
});
