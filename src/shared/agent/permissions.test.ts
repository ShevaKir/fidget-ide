import { describe, expect, it } from 'vitest';
import type { PermissionDecision } from './events';
import { ruleFor, ruleMatches, sessionProblems } from './permissions';
import { emptyTranscript } from './transcript';

const bash = (command: string) => ({ command });
const decision = (overrides: Partial<PermissionDecision>): PermissionDecision => ({
  toolUseId: 't1',
  tool: 'Bash',
  input: bash('rm a.txt'),
  allowed: false,
  reason: 'rule',
  ...overrides,
});

describe('ruleMatches', () => {
  it('reads Bash prefix, wildcard and exact rules', () => {
    expect(ruleMatches('Bash(rm:*)', 'Bash', bash('rm -rf x'))).toBe(true);
    expect(ruleMatches('Bash(rm:*)', 'Bash', bash('ls'))).toBe(false);
    expect(ruleMatches('Bash(npm run *)', 'Bash', bash('npm run test'))).toBe(true);
    expect(ruleMatches('Bash(npm test)', 'Bash', bash('npm test'))).toBe(true);
    expect(ruleMatches('Bash(npm test)', 'Bash', bash('npm test --watch'))).toBe(false);
  });

  it('matches a bare tool name and nothing else', () => {
    expect(ruleMatches('WebFetch', 'WebFetch', { url: 'https://x.dev' })).toBe(true);
    expect(ruleMatches('Bash', 'Read', { file_path: 'a' })).toBe(false);
    expect(ruleMatches('Read(*.env)', 'Read', { file_path: 'prod.env' })).toBe(true);
  });
});

describe('ruleFor', () => {
  const rules = [
    { behavior: 'allow' as const, rule: 'Bash(ls:*)', source: 'projectSettings' },
    { behavior: 'deny' as const, rule: 'Bash(rm:*)', source: 'flagSettings' },
  ];

  it('finds the rule of the same behavior', () => {
    expect(ruleFor(rules, decision({}))).toEqual(rules[1]);
    expect(ruleFor(rules, decision({ allowed: true, input: bash('ls -la') }))).toEqual(rules[0]);
  });

  it('gives nothing for a safe command or another reason', () => {
    expect(ruleFor(rules, decision({ allowed: true, input: bash('cat a') }))).toBeNull();
    expect(ruleFor(rules, decision({ reason: 'classifier' }))).toBeNull();
    expect(ruleFor(null, decision({}))).toBeNull();
  });
});

describe('sessionProblems', () => {
  it('lists failures in order and skips what the user decided', () => {
    const problems = sessionProblems({
      ...emptyTranscript,
      mcpServers: [
        { name: 'ok', status: 'connected' },
        { name: 'bad', status: 'failed', error: 'ENOENT' },
      ],
      settingsErrors: [{ file: 'settings.json', message: 'Invalid JSON' }],
      hookRuns: [
        { id: 'h1', name: 'PreToolUse:Bash', status: 'success' },
        { id: 'h2', name: 'Stop', status: 'error', exitCode: 1 },
      ],
      decisions: [decision({}), decision({ toolUseId: 't2', reason: 'user' })],
      rules: [{ behavior: 'deny', rule: 'Bash(rm:*)', source: 'flagSettings' }],
    });
    expect(problems.map((problem) => problem.kind)).toEqual(['mcp', 'settings', 'hook', 'blocked']);
    expect(problems[3]).toMatchObject({ rule: { rule: 'Bash(rm:*)' } });
  });
});
