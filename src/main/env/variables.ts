import { execa } from 'execa';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  ENV_NAME_PATTERN,
  envLevels,
  type EffectiveVariable,
  type EnvLevel,
  type EnvLevelState,
  type EnvSource,
  type EnvVariablesState,
} from '../../shared/env-variables';
import { settingsFileFor } from '../agent/claude/settings-files';

const sourceOf: Record<EnvLevel, string> = {
  user: 'userSettings',
  project: 'projectSettings',
  local: 'localSettings',
};

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function envFileFor(level: EnvLevel, cwd: string, env = process.env): string {
  const file = settingsFileFor(sourceOf[level], cwd, env);
  if (!file) throw new Error(`No settings file for ${level}`);
  return file;
}

/** The `env` block of a settings file's text; numbers and booleans read as the CLI passes them. */
export function readEnvBlock(text: string): Record<string, string> {
  const settings: unknown = text.trim() === '' ? {} : JSON.parse(text);
  if (!isObject(settings)) throw new Error('The settings file is not a JSON object');
  const env = settings['env'] ?? {};
  if (!isObject(env)) throw new Error('`env` in the settings file is not an object');
  return Object.fromEntries(
    Object.entries(env)
      .filter(([, value]) => value !== null && typeof value !== 'object')
      .map(([name, value]) => [name, String(value)]),
  );
}

/**
 * Sets one variable in the text of a settings file, or removes it with `null`, and returns the
 * new text. Everything else stays; an `env` left empty goes away. A file that is not a JSON
 * object is refused rather than overwritten.
 */
export function applyEnvChange(text: string, name: string, value: string | null): string {
  if (!ENV_NAME_PATTERN.test(name)) throw new Error('Not a variable name');
  const settings: unknown = text.trim() === '' ? {} : JSON.parse(text);
  if (!isObject(settings)) throw new Error('The settings file is not a JSON object');
  const env = settings['env'] ?? {};
  if (!isObject(env)) throw new Error('`env` in the settings file is not an object');
  const nextEnv: Json = Object.fromEntries(Object.entries(env).filter(([key]) => key !== name));
  if (value !== null) nextEnv[name] = value;
  const rest = Object.fromEntries(Object.entries(settings).filter(([key]) => key !== 'env'));
  const next = Object.keys(nextEnv).length === 0 ? rest : { ...settings, env: nextEnv };
  return `${JSON.stringify(next, null, 2)}\n`;
}

/**
 * The value each name ends up with: the CLI's own environment first, then the levels from
 * weakest to strongest; settings win over the environment (research, «Переменные `env`»).
 */
export function mergeEnv(
  processEnv: Record<string, string | undefined>,
  levels: { level: EnvLevel; variables: Record<string, string> }[],
): EffectiveVariable[] {
  const found = new Map<string, EffectiveVariable>();
  const put = (source: EnvSource, name: string, value: string) => {
    const before = found.get(name);
    found.set(name, {
      name,
      value,
      source,
      hides: before ? [...before.hides, before.source] : [],
    });
  };
  for (const [name, value] of Object.entries(processEnv)) {
    if (value !== undefined) put('process', name, value);
  }
  for (const { level, variables } of levels) {
    for (const [name, value] of Object.entries(variables)) put(level, name, value);
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Whether git ignores the local file; null outside a repository or without git. */
async function gitIgnores(file: string, cwd: string): Promise<boolean | null> {
  try {
    const { exitCode } = await execa('git', ['check-ignore', '-q', file], { cwd, reject: false });
    if (exitCode === 0) return true;
    if (exitCode === 1) return false;
    return null;
  } catch {
    return null;
  }
}

async function readLevel(level: EnvLevel, cwd: string): Promise<EnvLevelState> {
  const file = envFileFor(level, cwd);
  const ignored = level === 'local' ? await gitIgnores(file, cwd) : null;
  if (!existsSync(file)) return { level, file, variables: {}, error: null, ignored };
  try {
    return {
      level,
      file,
      variables: readEnvBlock(await readFile(file, 'utf8')),
      error: null,
      ignored,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { level, file, variables: {}, error: message, ignored };
  }
}

/** What a new session of the project gets, and where each value comes from (0.4.3). */
export async function envVariables(cwd: string): Promise<EnvVariablesState> {
  const levels = await Promise.all(envLevels.map((level) => readLevel(level, cwd)));
  return { levels, effective: mergeEnv(process.env, levels) };
}

/** Running sessions pick the change up by themselves (research, «Переменные `env`»). */
export async function setEnvVariable(
  cwd: string,
  level: EnvLevel,
  name: string,
  value: string | null,
): Promise<void> {
  const file = envFileFor(level, cwd);
  if (!existsSync(file) && value === null) return;
  const text = existsSync(file) ? await readFile(file, 'utf8') : '';
  const next = applyEnvChange(text, name, value);
  await mkdir(path.dirname(file), { recursive: true });
  // Through a temporary file: the CLI's watcher must never read a half-written one.
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, next);
  await rename(temporary, file);
}
