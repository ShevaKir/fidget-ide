import { homedir } from 'node:os';
import path from 'node:path';

/**
 * The file behind a rule source from `list_permission_rules`.
 * Flags, managed policy and session rules have no file the user can edit.
 */
export function settingsFileFor(
  source: string,
  cwd: string,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  if (source === 'projectSettings') return path.join(cwd, '.claude', 'settings.json');
  if (source === 'localSettings') return path.join(cwd, '.claude', 'settings.local.json');
  if (source === 'userSettings') {
    const config = env['CLAUDE_CONFIG_DIR'] || path.join(homedir(), '.claude');
    return path.join(config, 'settings.json');
  }
  return undefined;
}
