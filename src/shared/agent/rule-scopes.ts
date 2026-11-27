import type { RuleScope } from './events';

const SCOPE_SOURCES: Record<RuleScope, string> = {
  user: 'userSettings',
  project: 'projectSettings',
  local: 'localSettings',
};

/** The `list_permission_rules` source a scope writes to. */
export function sourceForScope(scope: RuleScope): string {
  return SCOPE_SOURCES[scope];
}

export function scopeForSource(source: string): RuleScope | null {
  const entry = Object.entries(SCOPE_SOURCES).find(([, value]) => value === source);
  return entry ? (entry[0] as RuleScope) : null;
}
