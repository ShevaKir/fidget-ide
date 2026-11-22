import { gitAt } from './git-run';
import { claudeProvider } from '../agent/claude/provider';

/**
 * The commit message button in the Changes window (D-117): a one-shot question to the
 * agent, outside the session, so the session's context stays clean.
 */

/** Enough for the model to see what changed; a bigger diff is cut, the stat stays whole. */
const MAX_DIFF_CHARS = 8000;
const RECENT_SUBJECTS = 5;

export const COMMIT_MESSAGE_SYSTEM =
  'You write git commit messages. Reply with the message only: no quotes, no code fences, no comments.';
export const COMMIT_MESSAGE_PROMPT =
  'Write the commit message for the diff on stdin, in the style of the recent subjects.';

/** What the model reads: the staged diff, or every change when nothing is staged. */
export async function commitMessageInput(root: string): Promise<string> {
  const git = gitAt(root);
  const staged = (await git.raw(['diff', '--cached', '--name-only'])).trim() !== '';
  const range = staged ? ['--cached'] : ['HEAD'];
  const hasHead = await git.raw(['rev-parse', '--verify', '--quiet', 'HEAD']).then(
    () => true,
    () => false,
  );
  if (!staged && !hasHead) range.splice(0, 1);
  const stat = await git.raw(['diff', '--stat', '--no-color', ...range]);
  let diff = await git.raw(['diff', '-U1', '--no-color', '--no-ext-diff', ...range]);
  if (diff.length > MAX_DIFF_CHARS) diff = `${diff.slice(0, MAX_DIFF_CHARS)}\n[diff cut]\n`;
  const untracked = staged ? '' : await git.raw(['ls-files', '--others', '--exclude-standard']);
  const subjects = hasHead
    ? await git.raw(['log', `-${RECENT_SUBJECTS}`, '--format=%s']).catch(() => '')
    : '';
  return [
    stat.trimEnd(),
    untracked && `New files:\n${untracked.trimEnd()}`,
    diff.trimEnd(),
    subjects && `Recent subjects:\n${subjects.trimEnd()}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function generateCommitMessage(root: string): Promise<string> {
  const install = await claudeProvider.detect();
  if (!install) throw new Error('Claude Code is not installed');
  return claudeProvider.ask(install.path, {
    cwd: root,
    system: COMMIT_MESSAGE_SYSTEM,
    prompt: COMMIT_MESSAGE_PROMPT,
    input: await commitMessageInput(root),
  });
}
