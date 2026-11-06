import { createHighlighterCore, type HighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';

const THEME = 'github-dark-default';

const languages: Record<string, () => Promise<unknown>> = {
  bash: () => import('shiki/langs/bash.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  diff: () => import('shiki/langs/diff.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  javascript: () => import('shiki/langs/javascript.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  jsx: () => import('shiki/langs/jsx.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  typescript: () => import('shiki/langs/typescript.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
};

const aliases: Record<string, string> = {
  js: 'javascript',
  md: 'markdown',
  py: 'python',
  rs: 'rust',
  sh: 'bash',
  shell: 'bash',
  ts: 'typescript',
  yml: 'yaml',
  zsh: 'bash',
};

let highlighter: Promise<HighlighterCore> | null = null;

function getHighlighter(): Promise<HighlighterCore> {
  // The JS regex engine avoids WebAssembly, which the CSP forbids.
  return (highlighter ??= createHighlighterCore({
    themes: [import('shiki/themes/github-dark-default.mjs')],
    langs: [],
    engine: createJavaScriptRegexEngine(),
  }));
}

/**
 * Colors a code element. Spans are styled through the DOM because the strict CSP
 * blocks the inline style attributes that shiki's HTML output relies on.
 */
export async function highlightElement(element: HTMLElement, rawLanguage: string): Promise<void> {
  const language = aliases[rawLanguage] ?? rawLanguage;
  const loadLanguage = languages[language];
  if (!loadLanguage) return;

  const shiki = await getHighlighter();
  await shiki.loadLanguage(loadLanguage() as Parameters<typeof shiki.loadLanguage>[0]);

  const code = element.textContent;
  const { tokens } = shiki.codeToTokens(code, { lang: language, theme: THEME });

  const fragment = document.createDocumentFragment();
  tokens.forEach((line, index) => {
    if (index > 0) fragment.append('\n');
    for (const token of line) {
      const span = document.createElement('span');
      span.textContent = token.content;
      if (token.color) span.style.color = token.color;
      fragment.append(span);
    }
  });

  // The text may have changed while the highlighter was loading.
  if (element.textContent === code) element.replaceChildren(fragment);
}
