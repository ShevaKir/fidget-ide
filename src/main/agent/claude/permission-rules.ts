import type { RuleChange } from '../../../shared/agent/events';

export { scopeForSource, sourceForScope } from '../../../shared/agent/rule-scopes';

/** `Bash`, `Bash(npm test:*)`, `mcp__server__tool`, `Read(./src/**)`: a tool name, then optional brackets. */
const RULE_PATTERN = /^[\w.:*-]+(\(.+\))?$/;
const RULE_MAX_LENGTH = 500;

export function isValidRule(rule: string): boolean {
  return rule.length <= RULE_MAX_LENGTH && !/[\r\n]/.test(rule) && RULE_PATTERN.test(rule);
}

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Applies one change to the text of a settings file and returns the new text.
 * Everything else in the file stays; a missing or empty file starts as `{}`.
 * A file that is not a JSON object is refused rather than overwritten.
 */
export function applyRuleChange(text: string, change: RuleChange): string {
  const settings: unknown = text.trim() === '' ? {} : JSON.parse(text);
  if (!isObject(settings)) throw new Error('The settings file is not a JSON object');
  const permissions = settings['permissions'] ?? {};
  if (!isObject(permissions))
    throw new Error('`permissions` in the settings file is not an object');
  const current = permissions[change.behavior] ?? [];
  if (!Array.isArray(current)) {
    throw new Error(`\`permissions.${change.behavior}\` in the settings file is not a list`);
  }

  const without = current.filter((item) => item !== change.rule);
  const next = change.action === 'add' ? [...without, change.rule] : without;
  // Lists and objects left empty go away, so a removed rule leaves the file as it was.
  const nextPermissions = Object.fromEntries(
    Object.entries({ ...permissions, [change.behavior]: next }).filter(
      ([, value]) => !Array.isArray(value) || value.length > 0,
    ),
  );
  const rest = Object.fromEntries(
    Object.entries(settings).filter(([key]) => key !== 'permissions'),
  );
  const nextSettings: Json =
    Object.keys(nextPermissions).length === 0
      ? rest
      : { ...settings, permissions: nextPermissions };
  return `${JSON.stringify(nextSettings, null, 2)}\n`;
}
