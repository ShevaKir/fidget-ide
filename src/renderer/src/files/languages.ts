const languageByExtension: Record<string, string> = {
  bash: 'bash',
  bat: 'bat',
  c: 'c',
  cc: 'cpp',
  cfg: 'ini',
  cjs: 'javascript',
  cmd: 'bat',
  cpp: 'cpp',
  cs: 'csharp',
  csproj: 'xml',
  css: 'css',
  cts: 'typescript',
  dart: 'dart',
  diff: 'diff',
  dockerfile: 'docker',
  go: 'go',
  gql: 'graphql',
  graphql: 'graphql',
  h: 'c',
  hpp: 'cpp',
  htm: 'html',
  html: 'html',
  ini: 'ini',
  java: 'java',
  js: 'javascript',
  json: 'json',
  jsx: 'jsx',
  kt: 'kotlin',
  kts: 'kotlin',
  less: 'less',
  lua: 'lua',
  md: 'markdown',
  mjs: 'javascript',
  mts: 'typescript',
  php: 'php',
  plist: 'xml',
  ps1: 'powershell',
  py: 'python',
  r: 'r',
  rb: 'ruby',
  rs: 'rust',
  scad: 'openscad',
  scala: 'scala',
  scss: 'scss',
  sh: 'bash',
  sql: 'sql',
  svelte: 'svelte',
  svg: 'xml',
  swift: 'swift',
  toml: 'toml',
  ts: 'typescript',
  tsx: 'tsx',
  vue: 'vue',
  xml: 'xml',
  yaml: 'yaml',
  yml: 'yaml',
  zsh: 'bash',
};

/** Files known by their whole name rather than an extension. */
const languageByName: Record<string, string> = {
  dockerfile: 'docker',
  makefile: 'make',
  'cmakelists.txt': 'make',
};

/** The highlighter's language for a file, by its name or extension. */
export function languageOf(path: string): string | undefined {
  const name = path.split('/').pop() ?? path;
  const byName = languageByName[name.toLowerCase()];
  if (byName) return byName;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? languageByExtension[name.slice(dot + 1).toLowerCase()] : undefined;
}
