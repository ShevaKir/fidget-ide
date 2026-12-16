import { describe, expect, it } from 'vitest';
import { isExternalUrl, isWebUrl } from './external-url';

describe('isExternalUrl', () => {
  it('allows web and mail links', () => {
    expect(isExternalUrl('https://example.com/a')).toBe(true);
    expect(isExternalUrl('mailto:a@example.com')).toBe(true);
  });

  it('rejects anything that could run or open local content', () => {
    expect(isExternalUrl('file:///etc/passwd')).toBe(false);
    expect(isExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isExternalUrl('vscode://file/x')).toBe(false);
    expect(isExternalUrl('not a url')).toBe(false);
    expect(isExternalUrl(1)).toBe(false);
  });
});

describe('isWebUrl', () => {
  it('allows only web pages', () => {
    expect(isWebUrl('https://example.com')).toBe(true);
    expect(isWebUrl('http://localhost:3000/x')).toBe(true);
    expect(isWebUrl('mailto:a@example.com')).toBe(false);
    expect(isWebUrl('file:///etc/passwd')).toBe(false);
    expect(isWebUrl(null)).toBe(false);
  });
});
