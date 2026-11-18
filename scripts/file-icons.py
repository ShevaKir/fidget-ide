"""Copies the file icons Fidget IDE uses from material-icon-theme and writes the lookup table.

Usage, from the repository root:
  npm pack material-icon-theme@<version> --pack-destination /tmp/icons
  tar -xzf /tmp/icons/material-icon-theme-<version>.tgz -C /tmp/icons
  python3 -I scripts/file-icons.py /tmp/icons/package src/renderer/src/files/icons src/renderer/src/files/iconMap.ts
  npx prettier --write src/renderer/src/files/iconMap.ts

Add formats to CATALOG below; anything not listed shows the generic file or folder icon.
"""
import json, os, shutil, sys

src, out_dir, ts_out = sys.argv[1], sys.argv[2], sys.argv[3]
version = json.load(open(os.path.join(src, 'package.json')))['version']
m = json.load(open(os.path.join(src, 'dist/material-icons.json')))
fe, fn, li, fo, foe = m['fileExtensions'], m['fileNames'], m['languageIds'], m['folderNames'], m['folderNamesExpanded']

LANG = {'ts':'typescript','tsx':'typescriptreact','js':'javascript','mjs':'javascript','cjs':'javascript','jsx':'javascriptreact',
 'py':'python','rs':'rust','go':'go','java':'java','c':'c','h':'c','cpp':'cpp','hpp':'cpp','cs':'csharp','rb':'ruby','php':'php',
 'lua':'lua','dart':'dart','scala':'scala','swift':'swift','sh':'shellscript','bash':'shellscript','zsh':'shellscript','ps1':'powershell',
 'sql':'sql','r':'r','html':'html','css':'css','scss':'scss','sass':'sass','less':'less','vue':'vue','svelte':'svelte','json':'json',
 'jsonc':'jsonc','yaml':'yaml','yml':'yaml','toml':'toml','xml':'xml','md':'markdown','txt':'plaintext','csv':'csv','tsv':'tsv',
 'ini':'ini','graphql':'graphql','proto':'proto','tex':'latex','ex':'elixir','exs':'elixir','hs':'haskell','clj':'clojure',
 'erl':'erlang','jl':'julia','nim':'nim','zig':'zig','m':'objective-c','pl':'perl','fs':'fsharp','elm':'elm','ipynb':'jupyter',
 'log':'log','diff':'diff','patch':'diff','bat':'bat','cmd':'bat','tf':'terraform','nix':'nix','sol':'solidity','glsl':'glsl',
 'wgsl':'wgsl','hlsl':'hlsl','pdf':'pdf','svg':'svg','vb':'vb','groovy':'groovy','coffee':'coffeescript','pug':'pug','hbs':'handlebars',
 'twig':'twig','mdx':'markdown'}

CATALOG = [
 ('languages', 'ext', 'ts tsx js jsx mjs cjs py rs go java kt kts swift c h cpp hpp cs fs rb php lua dart scala ex exs erl hs clj jl nim zig r m pl groovy coffee sol vb'.split()),
 ('web', 'ext', 'html css scss sass less vue svelte astro pug hbs twig wasm'.split()),
 ('shell', 'ext', 'sh bash zsh fish ps1 bat cmd'.split()),
 ('data', 'ext', 'json jsonc jsonl yaml yml toml xml ini env csv tsv sql db sqlite graphql proto lock log ipynb parquet'.split()),
 ('documents', 'ext', 'md mdx txt pdf doc docx odt rtf xls xlsx ods ppt pptx odp tex epub key'.split()),
 ('images', 'ext', 'png jpg jpeg gif webp avif bmp ico svg tif tiff psd ai fig sketch xcf heic raw'.split()),
 ('video', 'ext', 'mp4 mov webm mkv avi m4v wmv flv'.split()),
 ('audio', 'ext', 'mp3 wav flac ogg m4a aac opus mid'.split()),
 ('models', 'ext', 'stl obj 3mf fbx gltf glb blend scad step stp iges dae ply usdz dwg dxf gcode'.split()),
 ('archives', 'ext', 'zip tar gz tgz bz2 xz 7z rar dmg iso deb rpm apk jar'.split()),
 ('fonts', 'ext', 'ttf otf woff woff2'.split()),
 ('other', 'ext', 'diff patch exe dll so dylib bin pem key crt tf nix glsl wgsl hlsl'.split()),
 ('special', 'name', ['package.json','package-lock.json','yarn.lock','pnpm-lock.yaml','bun.lockb','tsconfig.json','jsconfig.json',
   '.gitignore','.gitattributes','.gitmodules','.editorconfig','.env.local','.npmrc','.nvmrc','.prettierrc','.prettierrc.json',
   '.prettierignore','eslint.config.js','.eslintrc.json','vite.config.ts','vitest.config.ts','playwright.config.ts','electron-builder.yml',
   'webpack.config.js','tailwind.config.js','babel.config.js','Dockerfile','docker-compose.yml','compose.yaml','.dockerignore',
   'Makefile','CMakeLists.txt','README.md','LICENSE','CHANGELOG.md','CONTRIBUTING.md','CLAUDE.md','AGENTS.md','Cargo.toml','Cargo.lock',
   'go.mod','go.sum','requirements.txt','pyproject.toml','Pipfile','poetry.lock','Gemfile','Gemfile.lock','composer.json','build.gradle',
   'pom.xml','.travis.yml','netlify.toml','vercel.json','firebase.json','robots.txt','favicon.ico','manifest.json']),
 ('folders', 'folder', ['src','lib','test','tests','__tests__','e2e','docs','.git','.github','.vscode','.idea','.claude','node_modules',
   'dist','out','build','public','assets','images','img','icons','fonts','styles','css','components','hooks','utils','helpers','scripts',
   'config','server','client','api','routes','models','views','controllers','services','store','types','i18n','locales','database','db',
   'migrations','fixtures','mocks','examples','templates','vendor','packages','apps','bin','tools','docker','.husky','logs','temp','tmp',
   'android','ios','main','shared','spec','design']),
]

EXTRA_EXT = {'scad': '3d', 'gcode': '3d', 'dylib': fe.get('so')}
fn = {**fn, '.dockerignore': 'docker'}
def ext_icon(ext):
    return fe.get(ext) or li.get(LANG.get(ext, '')) or EXTRA_EXT.get(ext)

used = {'file', 'folder', 'folder-open'}
catalog, missing = [], []
ext_map, name_map, folder_map = {}, {}, {}
for cat, kind, items in CATALOG:
    entries = []
    for item in items:
        if kind == 'ext':
            icon = ext_icon(item)
            if icon: ext_map[item] = icon
        elif kind == 'name':
            icon = fn.get(item) or fn.get(item.lower()) or ext_icon(item.rsplit('.',1)[-1] if '.' in item[1:] else '')
            if icon: name_map[item.lower()] = icon
        else:
            icon = fo.get(item)
            if icon:
                folder_map[item] = icon
                used.add(foe.get(item, icon + '-open'))
        if not icon: missing.append(f'{cat}:{item}'); continue
        if item not in [e[0] for e in entries]: entries.append((item, icon))
        used.add(icon)
    catalog.append((cat, kind, entries))

os.makedirs(out_dir, exist_ok=True)
for name in sorted(used):
    p = os.path.join(src, 'icons', name + '.svg')
    if os.path.exists(p): shutil.copy(p, os.path.join(out_dir, name + '.svg'))
    else: missing.append('svg:' + name)
shutil.copy(os.path.join(src, 'LICENSE'), os.path.join(out_dir, 'LICENSE'))

def obj(d): return '{\n' + ''.join(f"  {json.dumps(k)}: {json.dumps(v)},\n" for k, v in sorted(d.items())) + '}'
cats = '[\n' + ''.join(f"  {{ id: {json.dumps(c)}, kind: {json.dumps(k)}, items: {json.dumps([e[0] for e in es])} }},\n" for c, k, es in catalog) + ']'
open(ts_out, 'w').write(f"""// Generated by scripts/file-icons.py from material-icon-theme {version} (MIT, see icons/LICENSE).\n// Only the icons listed here are copied; edit the script, not this file.

/** Extension, lower case, to icon name. */
export const extensionIcons: Record<string, string> = {obj(ext_map)};

/** Whole file name, lower case, to icon name; wins over the extension. */
export const fileNameIcons: Record<string, string> = {obj(name_map)};

/** Folder name to icon name; the open folder uses `<name>-open`. */
export const folderIcons: Record<string, string> = {obj(folder_map)};

/** The formats shown in the UI kit, by category. */
export const iconCatalog: {{ id: string; kind: 'ext' | 'name' | 'folder'; items: string[] }}[] = {cats};
""")
print('icons', len(used), 'missing', len(missing))
print(' '.join(missing))
