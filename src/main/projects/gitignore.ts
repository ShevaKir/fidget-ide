import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { claudeProvider } from '../agent/claude/provider';

/**
 * The starter `.gitignore` of the init form (D-121): a one-shot question to the agent,
 * outside any session, with the project's top folders as the only context.
 */

const MAX_TOP_ENTRIES = 200;
const MAX_FOLDERS_OPENED = 40;
const MAX_CHILD_ENTRIES = 15;
const MAX_INPUT_CHARS = 8000;

export const GITIGNORE_SYSTEM =
  'You write .gitignore files. Reply with the file content only: no code fences, no explanations.';
export const GITIGNORE_PROMPT =
  'Write a short starter .gitignore for the project whose files are listed on stdin. ' +
  'Ignore dependencies, build output, caches, logs, local environment and secret files, ' +
  'editor and OS clutter that apply to this project. Group lines with short # comments.';

async function entries(folder: string): Promise<string[]> {
  const list = await readdir(folder, { withFileTypes: true }).catch(() => []);
  return list
    .filter((entry) => entry.name !== '.git')
    .map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name))
    .sort((a, b) => a.localeCompare(b));
}

/** The project's first two levels, folders marked with `/`, cut to a size the model reads fast. */
export async function gitignoreInput(root: string): Promise<string> {
  const top = (await entries(root)).slice(0, MAX_TOP_ENTRIES);
  const lines: string[] = [];
  let opened = 0;
  for (const name of top) {
    lines.push(name);
    if (!name.endsWith('/') || opened >= MAX_FOLDERS_OPENED) continue;
    opened++;
    const children = await entries(path.join(root, name));
    for (const child of children.slice(0, MAX_CHILD_ENTRIES)) lines.push(`  ${name}${child}`);
    if (children.length > MAX_CHILD_ENTRIES) {
      lines.push(`  ${name}… ${children.length - MAX_CHILD_ENTRIES} more`);
    }
  }
  const text = lines.join('\n');
  return text.length > MAX_INPUT_CHARS ? `${text.slice(0, MAX_INPUT_CHARS)}\n[list cut]` : text;
}

export async function suggestGitignore(root: string): Promise<string> {
  const install = await claudeProvider.detect();
  if (!install) throw new Error('Claude Code is not installed');
  return claudeProvider.ask(install.path, {
    cwd: root,
    system: GITIGNORE_SYSTEM,
    prompt: GITIGNORE_PROMPT,
    input: (await gitignoreInput(root)) || '(empty folder)',
  });
}
