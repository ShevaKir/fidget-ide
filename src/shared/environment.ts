/**
 * The environment section of the settings (0.4.1, D-147): the tools Fidget IDE works on top of,
 * whether they are there and signed in, and what installs them (spec 4.23).
 */

export const toolIds = ['git', 'claude', 'gh', 'chrome', 'packageManager'] as const;
export type ToolId = (typeof toolIds)[number];

export type ToolGroup = 'required' | 'recommended' | 'optional' | 'system';

/** A command Fidget IDE runs in a terminal tab after the user saw it and agreed. */
export interface ToolCommand {
  /** Exactly what runs, as the user would type it. */
  command: string;
  /** Asks for an administrator password (`sudo`, the Homebrew installer). */
  admin: boolean;
}

export interface ToolStatus {
  id: ToolId;
  group: ToolGroup;
  /** The package manager's own name, such as Homebrew; null for the other tools. */
  label: string | null;
  found: boolean;
  path: string | null;
  version: string | null;
  /** Null where signing in does not apply or could not be read. */
  signedIn: boolean | null;
  /** The account the tool is signed in with, as the tool reports it. */
  account: string | null;
  /** Other installs found on PATH besides the one in use (Claude Code). */
  others: string[];
  install: ToolCommand | null;
  signIn: ToolCommand | null;
  /** Why it cannot be installed from here, such as "needs Homebrew". */
  installHint: 'needsPackageManager' | 'manual' | null;
}

export interface GitIdentity {
  name: string;
  email: string;
}

export interface ProxyVariable {
  name: string;
  /** A password in the URL is masked. */
  value: string;
}

export interface EnvironmentState {
  /** `process.platform` of main. */
  platform: string;
  tools: ToolStatus[];
  /** Null when git is missing. */
  gitIdentity: GitIdentity | null;
  proxy: ProxyVariable[];
}

export type ToolActionKind = 'install' | 'signIn';

export const groupOf: Record<ToolId, ToolGroup> = {
  git: 'required',
  claude: 'required',
  gh: 'recommended',
  chrome: 'optional',
  packageManager: 'system',
};
