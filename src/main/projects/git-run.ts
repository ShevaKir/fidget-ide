import { simpleGit, type SimpleGit } from 'simple-git';

/**
 * Git for Fidget's own reads and writes. `git status` normally refreshes the index under
 * `index.lock`; with optional locks off, the app's frequent reads never block a `git add`
 * from the user, the agent or the Changes window. Set on the process, since simple-git
 * refuses a custom environment that carries the user's `GIT_EDITOR`.
 */
process.env['GIT_OPTIONAL_LOCKS'] = '0';

export function gitAt(root: string): SimpleGit {
  return simpleGit(root);
}

const LOCK_RETRIES = 10;
const LOCK_WAIT_MS = 100;

/**
 * Runs a write that needs the index; when another git process holds `index.lock`, such as
 * the agent or a terminal, it waits and tries again instead of failing.
 */
export async function withIndexLock<T>(write: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await write();
    } catch (error) {
      const locked = error instanceof Error && error.message.includes('index.lock');
      if (!locked || attempt >= LOCK_RETRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, LOCK_WAIT_MS));
    }
  }
}
