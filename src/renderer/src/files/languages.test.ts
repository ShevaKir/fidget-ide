import { describe, expect, it } from 'vitest';
import { getHighlighter, knownLanguages, loadLanguage, THEME } from '../session/highlight';
import { languageOf } from './languages';

describe('languageOf', () => {
  it('knows files that start with a dot', () => {
    expect(languageOf('.env')).toBe('dotenv');
    expect(languageOf('app/.env.local')).toBe('dotenv');
    expect(languageOf('.env.production')).toBe('dotenv');
    expect(languageOf('.zshrc')).toBe('bash');
    expect(languageOf('.editorconfig')).toBe('ini');
    expect(languageOf('.prettierrc')).toBe('jsonc');
  });

  it('knows files by their whole name', () => {
    expect(languageOf('Dockerfile')).toBe('docker');
    expect(languageOf('Dockerfile.dev')).toBe('docker');
    expect(languageOf('Makefile')).toBe('make');
    expect(languageOf('CMakeLists.txt')).toBe('cmake');
    expect(languageOf('Gemfile')).toBe('ruby');
    expect(languageOf('tsconfig.node.json')).toBe('jsonc');
  });

  it('goes by the extension otherwise', () => {
    expect(languageOf('src/main.ts')).toBe('typescript');
    expect(languageOf('config.env')).toBe('dotenv');
    expect(languageOf('main.tf')).toBe('terraform');
    expect(languageOf('notes.txt')).toBeUndefined();
    expect(languageOf('.gitignore')).toBeUndefined();
  });
});

describe('the highlighter', () => {
  // Some grammars need the WebAssembly engine, which the CSP forbids: each must work without it.
  it.each(knownLanguages())('colors %s with the JavaScript regex engine', async (language) => {
    expect(await loadLanguage(language)).toBe(language);
    const shiki = await getHighlighter();
    const { tokens } = shiki.codeToTokens('# a = "b" 1\n', { lang: language, theme: THEME });
    expect(tokens.length).toBeGreaterThan(0);
  });

  it('colors a .env file', async () => {
    const language = await loadLanguage(languageOf('.env') ?? '');
    const shiki = await getHighlighter();
    const { tokens } = shiki.codeToTokens('# comment\nAPI_URL="https://x"\n', {
      lang: language ?? '',
      theme: THEME,
    });
    const colors = new Set(tokens.flat().map((token) => token.color));
    expect(colors.size).toBeGreaterThan(1);
  });
});
