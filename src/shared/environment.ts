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
  /** The official install page the command comes from (D-150); null where there is none. */
  source: string | null;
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

/** What a run does: installs a tool, signs in to it, or updates Claude Code (D-149). */
export type ToolRunKind = ToolActionKind | 'update';

/**
 * What the program waits for: `password` and `input` are typed in the details, `deviceCode`
 * and `browser` are answered with buttons on the card.
 */
export type ToolRunWait = 'password' | 'input' | 'deviceCode' | 'browser';

export type ToolRunPhase = 'running' | 'waiting' | 'done' | 'failed' | 'stopped';

/**
 * An install, a sign-in or an update in progress (D-149): a card under the tool's row, with
 * the terminal it runs in folded into the details.
 */
export interface ToolRun {
  /** The terminal's id: the details attach to it. */
  id: string;
  tool: ToolId;
  kind: ToolRunKind;
  /** Exactly what runs, as the confirmation showed it. */
  command: string;
  phase: ToolRunPhase;
  /** Set while the phase is `waiting`. */
  wait: ToolRunWait | null;
  /** The last line of output, without colors; empty before the first one. */
  lastLine: string;
  /** The one-time code `gh auth login --web` asks to enter in the browser. */
  deviceCode: string | null;
  /** A sign-in page the program printed. */
  url: string | null;
  exitCode: number | null;
}

export const runKey = (tool: ToolId, kind: ToolRunKind) => `${tool}:${kind}`;

/**
 * Git with a name and an email, and Claude Code signed in: what a first session needs. Until
 * then Launcher shows its setup (D-149). A sign-in that could not be read does not hold it up.
 */
export function requiredReady(state: EnvironmentState): boolean {
  const find = (id: ToolId) => state.tools.find((tool) => tool.id === id);
  const git = find('git');
  const claude = find('claude');
  return (
    git?.found === true &&
    Boolean(state.gitIdentity?.name && state.gitIdentity.email) &&
    claude?.found === true &&
    claude.signedIn !== false
  );
}
