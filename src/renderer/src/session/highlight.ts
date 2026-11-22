import { createHighlighterCore, type HighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';

export const THEME = 'github-dark-default';

const languages: Record<string, () => Promise<unknown>> = {
  bash: () => import('shiki/langs/bash.mjs'),
  bat: () => import('shiki/langs/bat.mjs'),
  c: () => import('shiki/langs/c.mjs'),
  cpp: () => import('shiki/langs/cpp.mjs'),
  csharp: () => import('shiki/langs/csharp.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  dart: () => import('shiki/langs/dart.mjs'),
  diff: () => import('shiki/langs/diff.mjs'),
  docker: () => import('shiki/langs/docker.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  graphql: () => import('shiki/langs/graphql.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  ini: () => import('shiki/langs/ini.mjs'),
  java: () => import('shiki/langs/java.mjs'),
  javascript: () => import('shiki/langs/javascript.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  jsx: () => import('shiki/langs/jsx.mjs'),
  kotlin: () => import('shiki/langs/kotlin.mjs'),
  less: () => import('shiki/langs/less.mjs'),
  lua: () => import('shiki/langs/lua.mjs'),
  make: () => import('shiki/langs/make.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  openscad: () => import('shiki/langs/openscad.mjs'),
  php: () => import('shiki/langs/php.mjs'),
  powershell: () => import('shiki/langs/powershell.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  r: () => import('shiki/langs/r.mjs'),
  ruby: () => import('shiki/langs/ruby.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  scala: () => import('shiki/langs/scala.mjs'),
  scss: () => import('shiki/langs/scss.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  svelte: () => import('shiki/langs/svelte.mjs'),
  swift: () => import('shiki/langs/swift.mjs'),
  toml: () => import('shiki/langs/toml.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  typescript: () => import('shiki/langs/typescript.mjs'),
  vue: () => import('shiki/langs/vue.mjs'),
  xml: () => import('shiki/langs/xml.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
};

const aliases: Record<string, string> = {
  cs: 'csharp',
  dockerfile: 'docker',
  h: 'c',
  hpp: 'cpp',
  kt: 'kotlin',
  makefile: 'make',
  ps1: 'powershell',
  rb: 'ruby',
  scad: 'openscad',
  svg: 'xml',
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

export function getHighlighter(): Promise<HighlighterCore> {
  // The JS regex engine avoids WebAssembly, which the CSP forbids.
  return (highlighter ??= createHighlighterCore({
    themes: [import('shiki/themes/github-dark-default.mjs')],
    langs: [],
    engine: createJavaScriptRegexEngine(),
  }));
}

/** Loads a language into the highlighter; returns its id, or null when it is unknown. */
export async function loadLanguage(rawLanguage: string): Promise<string | null> {
  const language = aliases[rawLanguage] ?? rawLanguage;
  const load = languages[language];
  if (!load) return null;
  const shiki = await getHighlighter();
  await shiki.loadLanguage(load() as Parameters<typeof shiki.loadLanguage>[0]);
  return language;
}

/**
 * Colors a code element. Spans are styled through the DOM because the strict CSP
 * blocks the inline style attributes that shiki's HTML output relies on.
 */
export async function highlightElement(element: HTMLElement, rawLanguage: string): Promise<void> {
  const language = await loadLanguage(rawLanguage);
  if (!language) return;
  const shiki = await getHighlighter();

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
