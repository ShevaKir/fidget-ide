import { describe, expect, it } from 'vitest';
import { compareVersions } from '../../../shared/claude-update';
import { installFromPath, parseDoctor, updateProgram } from './updates';

const homebrewDoctor = `Claude Code doctor

Running: package-manager (2.1.332)
Package manager: homebrew
Path: /opt/homebrew/Caskroom/claude-code@latest/2.1.332/claude
Auto-updates: Managed by package manager
Auto-update channel: latest
`;

describe('claude doctor', () => {
  it('reads the package manager and the channel', () => {
    expect(parseDoctor(homebrewDoctor)).toEqual({ method: 'homebrew', channel: 'latest' });
  });

  it('knows a native install and gives up on the unexpected', () => {
    expect(parseDoctor('Running: native (2.1.330)\nAuto-update channel: stable')).toEqual({
      method: 'native',
      channel: 'stable',
    });
    expect(parseDoctor('Package manager: macports')).toEqual({ method: 'other', channel: null });
    expect(parseDoctor('something else')).toEqual({ method: null, channel: null });
  });
});

describe('install from the path', () => {
  it('tells the Homebrew channels apart', () => {
    expect(installFromPath('/opt/homebrew/Caskroom/claude-code@latest/2.1.332/claude')).toEqual({
      method: 'homebrew',
      channel: 'latest',
    });
    expect(installFromPath('/opt/homebrew/Caskroom/claude-code/2.1.326/claude').channel).toBe(
      'stable',
    );
  });

  it('knows native and Windows paths', () => {
    expect(installFromPath('/Users/me/.local/bin/claude').method).toBe('native');
    expect(
      installFromPath('C:\\Users\\me\\AppData\\Local\\Microsoft\\WinGet\\Links\\claude.exe').method,
    ).toBe('winget');
    expect(installFromPath('/usr/local/bin/claude').method).toBeNull();
  });
});

describe('compareVersions', () => {
  it('compares part by part, not as text', () => {
    expect(compareVersions('2.1.332', '2.1.40')).toBe(1);
    expect(compareVersions('2.1.3', '2.1.3')).toBe(0);
    expect(compareVersions('2.0.9', '2.1.0')).toBe(-1);
    expect(compareVersions('2.1.3-beta', '2.1.3')).toBe(0);
  });
});

describe('update program', () => {
  it('runs the package manager itself, since `claude update` only prints its command', () => {
    expect(updateProgram('homebrew', 'latest')).toEqual({
      name: 'brew',
      args: ['upgrade', 'claude-code@latest'],
    });
    expect(updateProgram('homebrew', 'stable')?.args).toEqual(['upgrade', 'claude-code']);
    expect(updateProgram('winget', null)).toEqual({
      name: 'winget',
      args: ['upgrade', 'Anthropic.ClaudeCode'],
    });
  });

  it('leaves npm and unknown installs to `claude update`', () => {
    expect(updateProgram('npm', null)).toBeNull();
    expect(updateProgram(null, null)).toBeNull();
  });
});
