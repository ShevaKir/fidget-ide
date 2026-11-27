import { describe, expect, it } from 'vitest';
import { applyRuleChange, isValidRule, scopeForSource, sourceForScope } from './permission-rules';

const add = { action: 'add', behavior: 'allow', rule: 'Bash(npm test:*)', scope: 'local' } as const;
const remove = { ...add, action: 'remove' } as const;

describe('applyRuleChange', () => {
  it('starts a missing file and keeps everything else in an existing one', () => {
    expect(JSON.parse(applyRuleChange('', add))).toEqual({
      permissions: { allow: ['Bash(npm test:*)'] },
    });
    const text = JSON.stringify({ model: 'haiku', permissions: { deny: ['Bash(rm:*)'] } });
    expect(JSON.parse(applyRuleChange(text, add))).toEqual({
      model: 'haiku',
      permissions: { deny: ['Bash(rm:*)'], allow: ['Bash(npm test:*)'] },
    });
  });

  it('does not add a rule twice', () => {
    const once = applyRuleChange('', add);
    expect(JSON.parse(applyRuleChange(once, add)).permissions.allow).toEqual(['Bash(npm test:*)']);
  });

  it('removes a rule and drops lists left empty', () => {
    const text = JSON.stringify({ model: 'haiku', permissions: { allow: ['Bash(npm test:*)'] } });
    expect(JSON.parse(applyRuleChange(text, remove))).toEqual({ model: 'haiku' });
  });

  it('refuses a file it would break', () => {
    expect(() => applyRuleChange('{ broken', add)).toThrow();
    expect(() => applyRuleChange('[]', add)).toThrow('not a JSON object');
    expect(() => applyRuleChange('{"permissions":{"allow":"Bash"}}', add)).toThrow('not a list');
  });
});

describe('rules and scopes', () => {
  it('accepts tool names with optional brackets only', () => {
    expect(isValidRule('Bash')).toBe(true);
    expect(isValidRule('Bash(npm test:*)')).toBe(true);
    expect(isValidRule('mcp__github__create_issue')).toBe(true);
    expect(isValidRule('Read(./src/**)')).toBe(true);
    expect(isValidRule('')).toBe(false);
    expect(isValidRule('npm test')).toBe(false);
    expect(isValidRule('Bash(a)\nBash(b)')).toBe(false);
  });

  it('maps scopes to the sources the CLI names', () => {
    expect(sourceForScope('user')).toBe('userSettings');
    expect(scopeForSource('localSettings')).toBe('local');
    expect(scopeForSource('flagSettings')).toBeNull();
  });
});
