import { describe, expect, it } from 'vitest';
import { createI18n, resolveLanguage } from './i18n';
import en from './locales/en.json';
import uk from './locales/uk.json';

function keysOf(value: object, prefix = ''): string[] {
  return Object.entries(value)
    .flatMap(([key, child]) =>
      typeof child === 'object' ? keysOf(child, `${prefix}${key}.`) : [`${prefix}${key}`],
    )
    .sort();
}

describe('locales', () => {
  it('have the same keys', () => {
    expect(keysOf(uk)).toEqual(keysOf(en));
  });
});

describe('plurals', () => {
  it('uses Ukrainian one, few and many forms', async () => {
    const i18n = await createI18n('uk');
    expect(i18n.t('session.count', { count: 1 })).toBe('1 сесія');
    expect(i18n.t('session.count', { count: 3 })).toBe('3 сесії');
    expect(i18n.t('session.count', { count: 5 })).toBe('5 сесій');
    expect(i18n.t('session.count', { count: 21 })).toBe('21 сесія');
  });

  it('uses English forms', async () => {
    const i18n = await createI18n('en');
    expect(i18n.t('session.count', { count: 1 })).toBe('1 session');
    expect(i18n.t('session.count', { count: 2 })).toBe('2 sessions');
  });
});

describe('resolveLanguage', () => {
  it('maps system locales', () => {
    expect(resolveLanguage('uk-UA')).toBe('uk');
    expect(resolveLanguage('en-US')).toBe('en');
    expect(resolveLanguage('ru-RU')).toBe('en');
    expect(resolveLanguage(undefined)).toBe('en');
  });
});
