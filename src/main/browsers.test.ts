import { describe, expect, it } from 'vitest';
import { parseDesktopEntry, parseWindowsRegistry, splitExec } from './browsers';

describe('parseWindowsRegistry', () => {
  it('pairs each browser name with the program that opens it', () => {
    const output = [
      '',
      'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Google Chrome',
      '    (Default)    REG_SZ    Google Chrome',
      '',
      'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Google Chrome\\DefaultIcon',
      '    (Default)    REG_SZ    C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe,0',
      '',
      'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Google Chrome\\shell\\open\\command',
      '    (Default)    REG_SZ    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"',
      '',
      'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\IEXPLORE.EXE',
      '    (Default)    REG_SZ    Internet Explorer',
      '',
      'HKEY_LOCAL_MACHINE\\SOFTWARE\\Clients\\StartMenuInternet\\Microsoft Edge\\shell\\open\\command',
      '    (Default)    REG_EXPAND_SZ    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"',
    ].join('\r\n');
    expect(parseWindowsRegistry(output)).toEqual([
      {
        name: 'Google Chrome',
        program: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      },
      {
        name: 'Microsoft Edge',
        program: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      },
    ]);
  });
});

describe('splitExec', () => {
  it('keeps quoted words together', () => {
    expect(splitExec('"/opt/My Browser/run" --new-window %U')).toEqual([
      '/opt/My Browser/run',
      '--new-window',
      '%U',
    ]);
  });
});

describe('parseDesktopEntry', () => {
  it('reads a browser and keeps the link placeholder', () => {
    const text = [
      '[Desktop Entry]',
      'Type=Application',
      'Name=Firefox',
      'Exec=/usr/lib/firefox/firefox %u',
      'MimeType=text/html;x-scheme-handler/http;x-scheme-handler/https;',
      '',
      '[Desktop Action new-window]',
      'Name=New Window',
      'Exec=/usr/lib/firefox/firefox --new-window',
    ].join('\n');
    expect(parseDesktopEntry(text)).toEqual({
      name: 'Firefox',
      command: '/usr/lib/firefox/firefox',
      args: ['%u'],
    });
  });

  it('drops Flatpak markers and other field codes', () => {
    const text = [
      '[Desktop Entry]',
      'Type=Application',
      'Name=Chromium',
      'Exec=/usr/bin/flatpak run --command=chromium org.chromium.Chromium %i @@u %U @@',
      'MimeType=x-scheme-handler/https',
    ].join('\n');
    expect(parseDesktopEntry(text)?.args).toEqual([
      'run',
      '--command=chromium',
      'org.chromium.Chromium',
      '%U',
    ]);
  });

  it('skips apps that do not open web links', () => {
    const text =
      '[Desktop Entry]\nType=Application\nName=Editor\nExec=edit %f\nMimeType=text/plain;';
    expect(parseDesktopEntry(text)).toBeNull();
  });
});
