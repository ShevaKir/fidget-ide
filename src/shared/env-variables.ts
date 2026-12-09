/**
 * Variables for the agent (0.4.3, D-158): the `env` blocks of Claude Code's settings files,
 * and what a new session of the project ends up with.
 */

/** Claude Code's settings files that hold `env`, from weakest to strongest. */
export const envLevels = ['user', 'project', 'local'] as const;
export type EnvLevel = (typeof envLevels)[number];

/** Where a value comes from: the environment Fidget IDE starts the CLI with, or a level. */
export type EnvSource = 'process' | EnvLevel;

export interface EnvLevelState {
  level: EnvLevel;
  file: string;
  variables: Record<string, string>;
  /** The file is there but not a JSON object, or its `env` is not one; it is not written. */
  error: string | null;
  /** Local only: false when git would commit the file; null outside a repository. */
  ignored: boolean | null;
}

export interface EffectiveVariable {
  name: string;
  value: string;
  source: EnvSource;
  /** Weaker sources that set it too, which this value hides. */
  hides: EnvSource[];
}

export interface EnvVariablesState {
  levels: EnvLevelState[];
  /** Sorted by name. */
  effective: EffectiveVariable[];
}

/** A shell variable name; the CLI takes any key, but a shell cannot read other ones. */
export const ENV_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Values hidden until asked: the name says it is a key, a token or a password. */
export function looksSecret(name: string): boolean {
  return /TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|PRIVATE|CREDENTIAL|AUTH/i.test(name);
}
