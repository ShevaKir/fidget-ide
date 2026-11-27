/**
 * Languages counted in the status bar (0.2.8, D-125): code and markup, as GitHub counts
 * them. Data and prose (JSON, YAML, Markdown, plain text) are left out, as on GitHub.
 * Colors are GitHub linguist's, so a project looks the same as on its GitHub page.
 */

interface Language {
  name: string;
  color: string;
  extensions: string[];
  /** Whole file names, such as `Dockerfile`. */
  names?: string[];
}

const LANGUAGES: Language[] = [
  { name: 'TypeScript', color: '#3178c6', extensions: ['ts', 'tsx', 'mts', 'cts'] },
  { name: 'JavaScript', color: '#f1e05a', extensions: ['js', 'jsx', 'mjs', 'cjs'] },
  { name: 'Python', color: '#3572A5', extensions: ['py', 'pyw', 'pyi'] },
  { name: 'Java', color: '#b07219', extensions: ['java'] },
  { name: 'Kotlin', color: '#A97BFF', extensions: ['kt', 'kts'] },
  { name: 'C#', color: '#178600', extensions: ['cs', 'csx'] },
  { name: 'F#', color: '#b845fc', extensions: ['fs', 'fsi', 'fsx'] },
  { name: 'C', color: '#555555', extensions: ['c', 'h'] },
  {
    name: 'C++',
    color: '#f34b7d',
    extensions: ['cpp', 'cc', 'cxx', 'c++', 'hpp', 'hh', 'hxx', 'ino'],
  },
  { name: 'Objective-C', color: '#438eff', extensions: ['m', 'mm'] },
  { name: 'Swift', color: '#F05138', extensions: ['swift'] },
  { name: 'Go', color: '#00ADD8', extensions: ['go'] },
  { name: 'Rust', color: '#dea584', extensions: ['rs'] },
  {
    name: 'Ruby',
    color: '#701516',
    extensions: ['rb', 'rake', 'gemspec'],
    names: ['Rakefile', 'Gemfile'],
  },
  { name: 'PHP', color: '#4F5D95', extensions: ['php', 'phtml'] },
  { name: 'Dart', color: '#00B4AB', extensions: ['dart'] },
  { name: 'Scala', color: '#c22d40', extensions: ['scala', 'sc'] },
  { name: 'Elixir', color: '#6e4a7e', extensions: ['ex', 'exs'] },
  { name: 'Erlang', color: '#B83998', extensions: ['erl', 'hrl'] },
  { name: 'Haskell', color: '#5e5086', extensions: ['hs', 'lhs'] },
  { name: 'Clojure', color: '#db5855', extensions: ['clj', 'cljs', 'cljc', 'edn'] },
  { name: 'Lua', color: '#000080', extensions: ['lua'] },
  { name: 'R', color: '#198CE7', extensions: ['r'] },
  { name: 'Julia', color: '#a270ba', extensions: ['jl'] },
  { name: 'Perl', color: '#0298c3', extensions: ['pl', 'pm'] },
  { name: 'Zig', color: '#ec915c', extensions: ['zig'] },
  { name: 'Nim', color: '#ffc200', extensions: ['nim'] },
  { name: 'OCaml', color: '#ef7a08', extensions: ['ml', 'mli'] },
  { name: 'Groovy', color: '#4298b8', extensions: ['groovy', 'gradle'] },
  { name: 'Visual Basic .NET', color: '#945db7', extensions: ['vb'] },
  { name: 'Shell', color: '#89e051', extensions: ['sh', 'bash', 'zsh', 'fish'] },
  { name: 'PowerShell', color: '#012456', extensions: ['ps1', 'psm1', 'psd1'] },
  { name: 'Batchfile', color: '#C1F12E', extensions: ['bat', 'cmd'] },
  {
    name: 'Dockerfile',
    color: '#384d54',
    extensions: ['dockerfile'],
    names: ['Dockerfile', 'Containerfile'],
  },
  {
    name: 'Makefile',
    color: '#427819',
    extensions: ['mk', 'mak'],
    names: ['Makefile', 'GNUmakefile'],
  },
  { name: 'CMake', color: '#DA3434', extensions: ['cmake'], names: ['CMakeLists.txt'] },
  { name: 'HTML', color: '#e34c26', extensions: ['html', 'htm', 'xhtml'] },
  { name: 'CSS', color: '#663399', extensions: ['css'] },
  { name: 'SCSS', color: '#c6538c', extensions: ['scss'] },
  { name: 'Sass', color: '#a53b70', extensions: ['sass'] },
  { name: 'Less', color: '#1d365d', extensions: ['less'] },
  { name: 'Vue', color: '#41b883', extensions: ['vue'] },
  { name: 'Svelte', color: '#ff3e00', extensions: ['svelte'] },
  { name: 'Astro', color: '#ff5a03', extensions: ['astro'] },
  { name: 'GLSL', color: '#5686a5', extensions: ['glsl', 'vert', 'frag'] },
  { name: 'HLSL', color: '#aace60', extensions: ['hlsl'] },
  { name: 'ShaderLab', color: '#222c37', extensions: ['shader'] },
  { name: 'SQL', color: '#e38c00', extensions: ['sql'] },
  { name: 'OpenSCAD', color: '#e5cd45', extensions: ['scad'] },
  { name: 'Solidity', color: '#AA6746', extensions: ['sol'] },
  { name: 'Assembly', color: '#6E4C13', extensions: ['asm', 's'] },
  { name: 'Verilog', color: '#b2b7f8', extensions: ['v'] },
  { name: 'VHDL', color: '#adb2cb', extensions: ['vhd', 'vhdl'] },
  { name: 'Terraform', color: '#7B42BC', extensions: ['tf', 'hcl'] },
  { name: 'Jupyter Notebook', color: '#DA5B0B', extensions: ['ipynb'] },
  // GPU and games.
  { name: 'CUDA', color: '#3A4E3A', extensions: ['cu', 'cuh'] },
  { name: 'Metal', color: '#8f14e9', extensions: ['metal'] },
  { name: 'WGSL', color: '#1a5e9a', extensions: ['wgsl'] },
  { name: 'GDScript', color: '#355570', extensions: ['gd'] },
  // .NET and UI markup.
  { name: 'HTML+Razor', color: '#512be4', extensions: ['cshtml', 'razor'] },
  { name: 'QML', color: '#44a51c', extensions: ['qml'] },
  // Templates.
  { name: 'Handlebars', color: '#f7931e', extensions: ['hbs', 'handlebars'] },
  { name: 'Twig', color: '#c1d026', extensions: ['twig'] },
  { name: 'Liquid', color: '#67b8de', extensions: ['liquid'] },
  { name: 'Pug', color: '#a86454', extensions: ['pug', 'jade'] },
  { name: 'Jinja', color: '#a52a22', extensions: ['jinja', 'jinja2', 'j2'] },
  // Build and infrastructure.
  { name: 'Nix', color: '#7e7eff', extensions: ['nix'] },
  {
    name: 'Starlark',
    color: '#76d275',
    extensions: ['bzl', 'star'],
    names: ['BUILD.bazel', 'WORKSPACE', 'WORKSPACE.bazel', 'MODULE.bazel'],
  },
  { name: 'Gherkin', color: '#5B2063', extensions: ['feature'] },
  // Less common languages.
  { name: 'Elm', color: '#60B5CC', extensions: ['elm'] },
  { name: 'Gleam', color: '#ffaff3', extensions: ['gleam'] },
  { name: 'Crystal', color: '#000100', extensions: ['cr'] },
  { name: 'D', color: '#ba595e', extensions: ['d'] },
  { name: 'Fortran', color: '#4d41b1', extensions: ['f', 'for', 'f90', 'f95', 'f03', 'f08'] },
  { name: 'Pascal', color: '#E3F171', extensions: ['pas', 'pp', 'dpr', 'lpr'] },
  { name: 'Common Lisp', color: '#3fb68b', extensions: ['lisp', 'lsp', 'cl'] },
  { name: 'Scheme', color: '#1e4aec', extensions: ['scm', 'ss'] },
  { name: 'Racket', color: '#3c5caa', extensions: ['rkt'] },
  { name: 'Emacs Lisp', color: '#c065db', extensions: ['el'] },
  // `.pl` stays Perl: telling the two apart needs the file's content.
  { name: 'Prolog', color: '#74283c', extensions: ['prolog'] },
  { name: 'Cython', color: '#fedf5b', extensions: ['pyx', 'pxd', 'pxi'] },
];

export interface LanguageInfo {
  name: string;
  color: string;
}

const byExtension = new Map<string, LanguageInfo>();
const byName = new Map<string, LanguageInfo>();
for (const { name, color, extensions, names } of LANGUAGES) {
  for (const extension of extensions) byExtension.set(extension, { name, color });
  for (const file of names ?? []) byName.set(file, { name, color });
}

/** The language of a file by its name, or null for data, prose and unknown files. */
export function languageOf(fileName: string): LanguageInfo | null {
  const exact = byName.get(fileName);
  if (exact) return exact;
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return null;
  return byExtension.get(fileName.slice(dot + 1).toLowerCase()) ?? null;
}
