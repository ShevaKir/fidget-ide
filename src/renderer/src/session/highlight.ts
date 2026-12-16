import { createHighlighterCore, type HighlighterCore } from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';

export const THEME = 'github-dark-default';

const languages: Record<string, () => Promise<unknown>> = {
  asciidoc: () => import('shiki/langs/asciidoc.mjs'),
  asm: () => import('shiki/langs/asm.mjs'),
  astro: () => import('shiki/langs/astro.mjs'),
  awk: () => import('shiki/langs/awk.mjs'),
  bash: () => import('shiki/langs/bash.mjs'),
  bat: () => import('shiki/langs/bat.mjs'),
  bibtex: () => import('shiki/langs/bibtex.mjs'),
  c: () => import('shiki/langs/c.mjs'),
  clojure: () => import('shiki/langs/clojure.mjs'),
  cmake: () => import('shiki/langs/cmake.mjs'),
  codeowners: () => import('shiki/langs/codeowners.mjs'),
  coffee: () => import('shiki/langs/coffee.mjs'),
  cpp: () => import('shiki/langs/cpp.mjs'),
  crystal: () => import('shiki/langs/crystal.mjs'),
  csharp: () => import('shiki/langs/csharp.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  csv: () => import('shiki/langs/csv.mjs'),
  dart: () => import('shiki/langs/dart.mjs'),
  desktop: () => import('shiki/langs/desktop.mjs'),
  diff: () => import('shiki/langs/diff.mjs'),
  docker: () => import('shiki/langs/docker.mjs'),
  dotenv: () => import('shiki/langs/dotenv.mjs'),
  elixir: () => import('shiki/langs/elixir.mjs'),
  elm: () => import('shiki/langs/elm.mjs'),
  erlang: () => import('shiki/langs/erlang.mjs'),
  fish: () => import('shiki/langs/fish.mjs'),
  fsharp: () => import('shiki/langs/fsharp.mjs'),
  'git-commit': () => import('shiki/langs/git-commit.mjs'),
  glsl: () => import('shiki/langs/glsl.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  graphql: () => import('shiki/langs/graphql.mjs'),
  groovy: () => import('shiki/langs/groovy.mjs'),
  handlebars: () => import('shiki/langs/handlebars.mjs'),
  haskell: () => import('shiki/langs/haskell.mjs'),
  hcl: () => import('shiki/langs/hcl.mjs'),
  hlsl: () => import('shiki/langs/hlsl.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  http: () => import('shiki/langs/http.mjs'),
  ini: () => import('shiki/langs/ini.mjs'),
  java: () => import('shiki/langs/java.mjs'),
  javascript: () => import('shiki/langs/javascript.mjs'),
  jinja: () => import('shiki/langs/jinja.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  json5: () => import('shiki/langs/json5.mjs'),
  jsonc: () => import('shiki/langs/jsonc.mjs'),
  jsonl: () => import('shiki/langs/jsonl.mjs'),
  jsx: () => import('shiki/langs/jsx.mjs'),
  julia: () => import('shiki/langs/julia.mjs'),
  just: () => import('shiki/langs/just.mjs'),
  kotlin: () => import('shiki/langs/kotlin.mjs'),
  latex: () => import('shiki/langs/latex.mjs'),
  less: () => import('shiki/langs/less.mjs'),
  liquid: () => import('shiki/langs/liquid.mjs'),
  lisp: () => import('shiki/langs/lisp.mjs'),
  log: () => import('shiki/langs/log.mjs'),
  lua: () => import('shiki/langs/lua.mjs'),
  make: () => import('shiki/langs/make.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  mdx: () => import('shiki/langs/mdx.mjs'),
  nginx: () => import('shiki/langs/nginx.mjs'),
  nim: () => import('shiki/langs/nim.mjs'),
  nix: () => import('shiki/langs/nix.mjs'),
  nushell: () => import('shiki/langs/nushell.mjs'),
  'objective-c': () => import('shiki/langs/objective-c.mjs'),
  'objective-cpp': () => import('shiki/langs/objective-cpp.mjs'),
  ocaml: () => import('shiki/langs/ocaml.mjs'),
  openscad: () => import('shiki/langs/openscad.mjs'),
  pascal: () => import('shiki/langs/pascal.mjs'),
  perl: () => import('shiki/langs/perl.mjs'),
  php: () => import('shiki/langs/php.mjs'),
  po: () => import('shiki/langs/po.mjs'),
  powershell: () => import('shiki/langs/powershell.mjs'),
  prisma: () => import('shiki/langs/prisma.mjs'),
  properties: () => import('shiki/langs/properties.mjs'),
  proto: () => import('shiki/langs/proto.mjs'),
  pug: () => import('shiki/langs/pug.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  r: () => import('shiki/langs/r.mjs'),
  racket: () => import('shiki/langs/racket.mjs'),
  razor: () => import('shiki/langs/razor.mjs'),
  rst: () => import('shiki/langs/rst.mjs'),
  ruby: () => import('shiki/langs/ruby.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  sass: () => import('shiki/langs/sass.mjs'),
  scala: () => import('shiki/langs/scala.mjs'),
  scheme: () => import('shiki/langs/scheme.mjs'),
  scss: () => import('shiki/langs/scss.mjs'),
  solidity: () => import('shiki/langs/solidity.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  stylus: () => import('shiki/langs/stylus.mjs'),
  svelte: () => import('shiki/langs/svelte.mjs'),
  swift: () => import('shiki/langs/swift.mjs'),
  systemd: () => import('shiki/langs/systemd.mjs'),
  terraform: () => import('shiki/langs/terraform.mjs'),
  toml: () => import('shiki/langs/toml.mjs'),
  tsv: () => import('shiki/langs/tsv.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  twig: () => import('shiki/langs/twig.mjs'),
  typescript: () => import('shiki/langs/typescript.mjs'),
  vb: () => import('shiki/langs/vb.mjs'),
  verilog: () => import('shiki/langs/verilog.mjs'),
  vhdl: () => import('shiki/langs/vhdl.mjs'),
  vim: () => import('shiki/langs/vim.mjs'),
  vue: () => import('shiki/langs/vue.mjs'),
  wasm: () => import('shiki/langs/wasm.mjs'),
  wgsl: () => import('shiki/langs/wgsl.mjs'),
  xml: () => import('shiki/langs/xml.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
  zig: () => import('shiki/langs/zig.mjs'),
};

const aliases: Record<string, string> = {
  adoc: 'asciidoc',
  cjs: 'javascript',
  clj: 'clojure',
  cmd: 'bat',
  console: 'bash',
  cs: 'csharp',
  env: 'dotenv',
  ex: 'elixir',
  exs: 'elixir',
  fs: 'fsharp',
  gql: 'graphql',
  gradle: 'groovy',
  hbs: 'handlebars',
  hs: 'haskell',
  htm: 'html',
  jl: 'julia',
  mjs: 'javascript',
  ml: 'ocaml',
  objc: 'objective-c',
  pl: 'perl',
  protobuf: 'proto',
  psm1: 'powershell',
  shellscript: 'bash',
  tex: 'latex',
  tf: 'terraform',
  xaml: 'xml',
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

/** Every language the highlighter can load, for tests. */
export const knownLanguages = (): string[] => Object.keys(languages);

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
