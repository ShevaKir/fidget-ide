import log from 'electron-log/main';
import { shellEnv } from 'shell-env';

const TIMEOUT_MS = 5000;

/**
 * Apps started from Finder or Dock don't inherit PATH from shell profiles.
 * Copies the login shell environment into this process, keeping existing values
 * when the shell is slow or fails.
 */
export async function loadShellEnv(): Promise<void> {
  if (process.platform === 'win32') return;

  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${TIMEOUT_MS} ms`)), TIMEOUT_MS);
  });

  try {
    const env = await Promise.race([shellEnv(), timeout]);
    Object.assign(process.env, env);
  } catch (error) {
    log.warn('Could not load the login shell environment:', error);
  } finally {
    clearTimeout(timer);
  }
}
