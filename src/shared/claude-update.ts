/** How Claude Code got onto this machine, which decides how it updates (0.3.8, D-138). */
export type InstallMethod = 'homebrew' | 'winget' | 'npm' | 'native' | 'other';
export type UpdateChannel = 'latest' | 'stable';

/** The newest CLI that Fidget IDE was checked against; newer ones may change formats (4.15). */
export const TESTED_CLAUDE_VERSION = '2.1.332';

export interface ClaudeUpdate {
  /** The installed version, or null when the CLI did not say. */
  version: string | null;
  /** The newest version of the `latest` channel; null offline or when the check failed. */
  latest: string | null;
  method: InstallMethod | null;
  channel: UpdateChannel | null;
  /** A newer version exists and Fidget IDE can start the update; native installs update alone. */
  available: boolean;
  /** Shown before the update runs, such as `claude update`. */
  command: string;
  /** For a Homebrew install on the stable channel: how to move to `latest`. */
  switchCommand: string | null;
  newerThanTested: boolean;
  /** Sessions that keep the old version until they restart. */
  runningSessions: number;
}

/** `2.1.332` against `2.1.40`, part by part; a suffix such as `-beta` is ignored. */
export function compareVersions(a: string, b: string): number {
  const parts = (value: string) =>
    value
      .split(/[^\d.]/)[0]
      ?.split('.')
      .map(Number) ?? [];
  const left = parts(a);
  const right = parts(b);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return Math.sign(difference);
  }
  return 0;
}
