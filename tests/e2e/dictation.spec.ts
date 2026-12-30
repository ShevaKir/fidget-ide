import { expect, test, type ElectronApplication } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { createHarness, launch, openFromLauncher, openTrusted, type Harness } from './support/app';

/** 11 s of a public-domain speech; Chromium plays it in place of the microphone. */
const SPEECH = fileURLToPath(new URL('../fixtures/speech/jfk.wav', import.meta.url));

let harness: Harness;
test.beforeEach(() => {
  harness = createHarness();
});
test.afterEach(() => harness.cleanup());

/** The question of macOS would wait for a person. */
async function answerMicrophone(app: ElectronApplication, allowed: boolean) {
  await app.evaluate(({ systemPreferences }, value) => {
    systemPreferences.askForMediaAccess = () => Promise.resolve(value);
  }, allowed);
}

async function open(allowed = true) {
  const app = await launch(harness, {
    args: [
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${SPEECH}%noloop`,
      // Chromium's own sandbox does not let it read the file above.
      '--no-sandbox',
    ],
  });
  await answerMicrophone(app, allowed);
  const page = await openTrusted(app, await app.firstWindow(), harness.folder('project'));
  return { app, page, prompt: page.getByRole('textbox', { name: 'Message to agent' }) };
}

test('dictated speech lands at the caret and waits for Enter', async () => {
  const { page, prompt } = await open();
  await prompt.fill('Quote: END');
  await prompt.evaluate((input: HTMLTextAreaElement) => input.setSelectionRange(7, 7));

  await page.getByRole('button', { name: 'Dictate' }).click();
  const stop = page.getByRole('button', { name: 'Stop dictation' });
  await expect(stop).toBeVisible();
  // Words show up between the text around them while the speech goes on (D-176).
  await expect(prompt).toHaveValue(/^Quote: .*fellow.* END$/i, { timeout: 8_000 });
  await expect(stop).toBeVisible();
  await page.waitForTimeout(9_000);
  await stop.click();

  await expect(prompt).toHaveValue(
    /^Quote: .*ask not.*what your country can do for you.*for your country\. END$/i,
  );
  await expect(prompt).toBeFocused();
  await expect(page.getByRole('button', { name: 'Dictate' })).toBeEnabled();
});

test('Auto finds the language of the speech', async () => {
  const { page, prompt } = await open();
  await page.getByRole('button', { name: 'Dictation language' }).click();
  await page.getByRole('menuitem', { name: 'Auto' }).click();
  await expect(page.getByRole('button', { name: 'Dictation language' })).toHaveText('Auto');
  await page.getByRole('button', { name: 'Dictate' }).click();
  const stop = page.getByRole('button', { name: 'Stop dictation' });
  await expect(stop).toBeVisible();
  await page.waitForTimeout(11_500);
  await stop.click();
  await expect(prompt).toHaveValue(/fellow Americans.*ask not.*for your country\. $/i);
});

test('the mic is free again right after a short dictation', async () => {
  const { page } = await open();
  const mic = page.getByRole('button', { name: 'Dictate' });
  const stop = page.getByRole('button', { name: 'Stop dictation' });
  for (let round = 0; round < 2; round += 1) {
    await mic.click();
    await stop.click();
    await expect(mic).toBeEnabled();
  }
});

test('Enter while dictating ends the dictation instead of sending', async () => {
  const { page, prompt } = await open();
  await prompt.fill('Listen: ');
  await page.getByRole('button', { name: 'Dictate' }).click();
  await expect(page.getByRole('button', { name: 'Stop dictation' })).toBeVisible();
  await page.waitForTimeout(4_000);
  await prompt.press('Enter');
  await expect(prompt).toHaveValue(/^Listen: .*fellow Americans/i);
});

test('the language next to the mic is remembered', async () => {
  const { app, page } = await open();
  const language = page.getByRole('button', { name: 'Dictation language' });
  await language.click();
  await page.getByRole('menuitem', { name: 'Ukrainian' }).click();
  await expect(language).toHaveText('UK');
  await app.close();

  const again = await launch(harness);
  const reopened = await openFromLauncher(
    again,
    await again.firstWindow(),
    harness.folder('project'),
  );
  await expect(reopened.getByRole('button', { name: 'Dictation language' })).toHaveText('UK');
});

test('a refused microphone says where to allow it', async () => {
  test.skip(process.platform !== 'darwin', 'only macOS asks');
  const { page } = await open(false);
  await page.getByRole('button', { name: 'Dictate' }).click();
  await expect(page.getByText('may not use the microphone')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dictate' })).toBeEnabled();
});

test('holding Space dictates until it is let go, a press types a space', async () => {
  const { page, prompt } = await open();
  await prompt.fill('Listen:');
  await prompt.press('Space');
  await expect(prompt).toHaveValue('Listen: ');

  await page.keyboard.down('Space');
  await expect(page.getByRole('button', { name: 'Stop dictation' })).toBeVisible();
  await page.keyboard.down('Space');
  await expect(prompt).toHaveValue(/^Listen: \S.*fellow/i, { timeout: 8_000 });
  await page.keyboard.up('Space');
  await expect(page.getByRole('button', { name: 'Dictate' })).toBeEnabled();
  await expect(prompt).toHaveValue(/^Listen: \S.*fellow.*\S $/i);
});
