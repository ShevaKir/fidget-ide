import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isPage, mayLoad, pageFile } from './page-policy';

const page = path.resolve('/work/site/index.html');

describe('pageFile', () => {
  it('serves the page and the files it is made of', () => {
    expect(pageFile(page, '/index.html')).toEqual({ file: page, type: 'text/html' });
    expect(pageFile(page, '/css/my%20site.css')?.file).toBe(
      path.resolve('/work/site/css/my site.css'),
    );
  });

  it('serves nothing outside the folder, hidden or of another kind', () => {
    for (const address of [
      '/../secret.json',
      '/%2e%2e/secret.json',
      '/..%2fsecret.json',
      '/.git/config.json',
      '/.env',
      '/key.pem',
      '/',
      '/%E0%A4%A',
    ]) {
      expect(pageFile(page, address), address).toBeNull();
    }
  });
});

describe('mayLoad', () => {
  it('lets through the page itself and the hosts claude.ai allows', () => {
    expect(mayLoad('own://x/a.js', 'own')).toBe(true);
    expect(mayLoad('https://cdnjs.cloudflare.com/ajax/libs/d3.js', 'own')).toBe(true);
    expect(mayLoad('https://example.com/?data=1', 'own')).toBe(false);
    expect(mayLoad('http://cdnjs.cloudflare.com/a.js', 'own')).toBe(false);
    expect(mayLoad('https://cdnjs.cloudflare.com.evil.com/a.js', 'own')).toBe(false);
    expect(mayLoad('file:///etc/passwd', 'own')).toBe(false);
  });
});

describe('isPage', () => {
  it('knows HTML by its extension', () => {
    expect([isPage('/a/b.HTML'), isPage('/a/b.md')]).toEqual([true, false]);
  });
});
