import path from 'node:path';
import type { Language } from '../../shared/i18n';
import { claudeProvider } from '../agent/claude/provider';
import { readText } from './changes';
import { commitText } from './commit';
import { resolveInside } from './tree';

/**
 * Buttons that only explain go through a one-shot question to the agent (D-142): haiku,
 * no tools, no saved session. What the model needs goes to stdin, cut to a size it reads fast.
 */

const MAX_COMMIT_CHARS = 60_000;
const MAX_FILE_CHARS = 30_000;
const MAX_HUNK_CHARS = 20_000;

const LANGUAGE_NAMES: Record<Language, string> = { en: 'English', uk: 'Ukrainian' };

function systemPrompt(subject: string, language: Language): string {
  return (
    `You explain ${subject} to a developer. Be short and concrete: a sentence on the purpose, ` +
    `then the main points as a list. Use Markdown. Do not repeat the code back. ` +
    `Reply in ${LANGUAGE_NAMES[language]}.`
  );
}

export const COMMIT_EXPLAIN_SYSTEM = (language: Language) =>
  systemPrompt('what a git commit changed', language);
export const COMMIT_EXPLAIN_PROMPT =
  'What does the commit on stdin change, and why does it seem to do it?';
export const CODE_EXPLAIN_SYSTEM = (language: Language) =>
  systemPrompt('what a piece of code does', language);
export const CODE_EXPLAIN_PROMPT =
  'What does the changed piece of code on stdin do? The whole file follows it for context.';

function cut(text: string, limit: number, mark: string): string {
  return text.length > limit ? `${text.slice(0, limit)}\n[${mark} cut]\n` : text;
}

async function ask(root: string, system: string, prompt: string, input: string): Promise<string> {
  const install = await claudeProvider.detect();
  if (!install) throw new Error('Claude Code is not installed');
  return claudeProvider.ask(install.path, { cwd: root, system, prompt, input });
}

/** "What did this commit change?" in a commit's tab (0.3.9). */
export async function explainCommit(root: string, hash: string, language: Language) {
  const input = cut(await commitText(root, hash), MAX_COMMIT_CHARS, 'diff');
  return ask(root, COMMIT_EXPLAIN_SYSTEM(language), COMMIT_EXPLAIN_PROMPT, input);
}

/** "What does this code do?" on a hunk of the Changes tab (D-114, D-142). */
export async function explainCode(
  root: string,
  file: string,
  hunk: string,
  language: Language,
): Promise<string> {
  const content = await readText(resolveInside(root, file));
  const whole =
    typeof content === 'string' && content !== 'binary' && content !== 'tooLarge'
      ? cut(content, MAX_FILE_CHARS, 'file')
      : '';
  const input = [
    `File: ${file.split(path.sep).join('/')}`,
    `Changed piece:\n${cut(hunk, MAX_HUNK_CHARS, 'piece')}`,
    whole && `Whole file:\n${whole}`,
  ]
    .filter(Boolean)
    .join('\n\n');
  return ask(root, CODE_EXPLAIN_SYSTEM(language), CODE_EXPLAIN_PROMPT, input);
}
