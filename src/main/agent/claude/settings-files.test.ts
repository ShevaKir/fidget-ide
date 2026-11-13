import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { settingsFileFor } from './settings-files';

describe('settingsFileFor', () => {
  const cwd = path.join('/work', 'proj');

  it('maps project, local and user sources to their files', () => {
    expect(settingsFileFor('projectSettings', cwd)).toBe(
      path.join(cwd, '.claude', 'settings.json'),
    );
    expect(settingsFileFor('localSettings', cwd)).toBe(
      path.join(cwd, '.claude', 'settings.local.json'),
    );
    expect(settingsFileFor('userSettings', cwd, { CLAUDE_CONFIG_DIR: '/cfg' })).toBe(
      path.join('/cfg', 'settings.json'),
    );
  });

  it('has no file for flags and policy', () => {
    expect(settingsFileFor('flagSettings', cwd)).toBeUndefined();
    expect(settingsFileFor('policySettings', cwd)).toBeUndefined();
  });
});
