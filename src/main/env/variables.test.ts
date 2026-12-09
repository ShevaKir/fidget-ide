import { describe, expect, it } from 'vitest';
import { applyEnvChange, mergeEnv, readEnvBlock } from './variables';

describe('applyEnvChange', () => {
  it('adds a variable and keeps the rest of the file', () => {
    const text = JSON.stringify({ model: 'opus', env: { A: '1' } });
    expect(JSON.parse(applyEnvChange(text, 'B', '2'))).toEqual({
      model: 'opus',
      env: { A: '1', B: '2' },
    });
  });

  it('starts an empty file as an object', () => {
    expect(JSON.parse(applyEnvChange('', 'A', 'x'))).toEqual({ env: { A: 'x' } });
  });

  it('removes a variable and an env left empty', () => {
    const text = JSON.stringify({ model: 'opus', env: { A: '1' } });
    expect(JSON.parse(applyEnvChange(text, 'A', null))).toEqual({ model: 'opus' });
  });

  it('changes a value in place', () => {
    const text = JSON.stringify({ env: { A: '1', B: '2' } });
    expect(JSON.parse(applyEnvChange(text, 'A', '3'))).toEqual({ env: { B: '2', A: '3' } });
  });

  it('refuses files and names it cannot write safely', () => {
    expect(() => applyEnvChange('[]', 'A', '1')).toThrow('not a JSON object');
    expect(() => applyEnvChange('{"env":[]}', 'A', '1')).toThrow('not an object');
    expect(() => applyEnvChange('{}', '1A', '1')).toThrow('Not a variable name');
    expect(() => applyEnvChange('{}', 'A B', '1')).toThrow('Not a variable name');
  });
});

describe('readEnvBlock', () => {
  it('reads values as strings and skips nested ones', () => {
    expect(readEnvBlock('{"env":{"A":"x","B":1,"C":true,"D":{"e":1}}}')).toEqual({
      A: 'x',
      B: '1',
      C: 'true',
    });
  });

  it('reads a file without env as empty', () => {
    expect(readEnvBlock('{"model":"opus"}')).toEqual({});
    expect(readEnvBlock('')).toEqual({});
  });
});

describe('mergeEnv', () => {
  it('lets settings win over the environment, stronger levels over weaker', () => {
    const merged = mergeEnv({ A: 'process', Z: 'z' }, [
      { level: 'user', variables: { A: 'user', B: 'user' } },
      { level: 'project', variables: { A: 'project' } },
      { level: 'local', variables: { A: 'local' } },
    ]);
    expect(merged).toEqual([
      { name: 'A', value: 'local', source: 'local', hides: ['process', 'user', 'project'] },
      { name: 'B', value: 'user', source: 'user', hides: [] },
      { name: 'Z', value: 'z', source: 'process', hides: [] },
    ]);
  });
});
