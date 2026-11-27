# Fidget IDE

Electron app: a GUI over the `claude` CLI the user already has installed. Not a code editor. The agent session stream is the center of the screen, with tool windows around it. Always call the product "Fidget IDE" in full.

`docs/` is local and gitignored for now: a fresh clone won't have it.

## Starting work

1. Open [docs/roadmap/README.md](docs/roadmap/README.md) and find the current stage.
2. Read that stage in its version file. Do only that stage: leave its "Не входит" list and later stages alone.
3. Read only the spec parts the stage links to. Do not read `docs/spec/archive/` in full.
4. Check [docs/decisions.md](docs/decisions.md). When the spec and decisions disagree, decisions win.
5. After the stage, go through "Как проверить", tick the stage in the roadmap and update the "Текущий этап" line.

If a decision changes the spec or the order of work, record it in `docs/decisions.md`. Write new CLI facts to `docs/research/` instead of relying on memory.

## Commands

```sh
npm run dev        # run the app with hot reload
npm run build      # build into out/
npm run preview    # run the production build
npm run dist       # unsigned local app in dist/
npm run typecheck
npm run lint
npm run format
npm test           # unit tests
npm run test:e2e   # end-to-end tests with a fake CLI
npm run test:e2e:live  # tests with the real claude on a cheap model, uses the subscription
```

After every commit, run `npm run dist` so `dist/` holds the current app.

While working, run `typecheck`, `lint` and only the tests for the part you changed: `npx vitest run <files>` and `npx playwright test tests/e2e/<file>.spec.ts` (run `npm run build` first). Do not run the full `npm test` and `npm run test:e2e` on your own: they are slow. Recommend a full run at the end of a stage, and run it when the user asks. Every stage adds end-to-end tests for what its "Как проверить" block describes, in `tests/e2e/`. Tests never call the real CLI, except `live.spec.ts` (D-087): run it before ticking a stage that reads CLI data and after a CLI update, not on every change. Such a stage adds a live test for what the fake CLI cannot prove.

`samples/preview/` holds small files of every format the file view previews, for checking by hand: open that folder in Fidget IDE and start with its `README.md`. It is in git but not in the build and not linted. Do not name a folder in it `docs`: the root `.gitignore` hides every `docs/`.

## Architecture

- `src/main`: processes, files, git, provider. `src/preload`: narrow API. `src/renderer`: React. `src/shared`: types and schemas.
- Everything specific to Claude Code lives behind `AgentProvider`, in `ClaudeCodeProvider`. The UI only sees normalized `AgentEvent`s.
- All external JSON is parsed with Zod. CLI formats can change, so the parser is tested on real fixtures in `tests/fixtures/claude/`.
- Every UI action is a command in `CommandRegistry`. Buttons, menus, shortcuts and the palette all call the same command.
- Tool windows register in `ToolWindowRegistry`.
- Heavy panels (Monaco, three.js, PDF) load only when opened.

## Rules

- Electron: `contextIsolation`, no `nodeIntegration`, sandbox, strict CSP. The renderer gets no Node.js access; new capabilities are narrow preload methods.
- No text in components, only i18n keys in `en.json` and `uk.json`, with ICU for plurals. Agent output is not translated. Russian is not a product language, even where mockups use it.
- Write components as `export function`: the i18n lint rule does not check `export const X = () => ...`.
- Colors and sizes come only from the tokens in [docs/design/ui-kit.md](docs/design/ui-kit.md). Semantics: green running, amber waiting, blue done, red error, purple instructions and memory.
- Mockups in `docs/design/mockups/` are a reference for values, not code to copy. D-017 defines which one is canonical.
- Each piece of information appears in one place. Only things that need action get a border.
- No telemetry. No service tokens in app storage.
- Never edit the user's settings files for Fidget's own needs: connect hooks, MCP and the rest through session launch parameters.
- Auth only through the user's CLI. No Agent SDK and no API keys (spec section 3.2).
- Branding: no "Claude" in the name, and don't look like an Anthropic product.
- Take dependencies from spec section 2.1, adjusted by `decisions.md`. A new dependency is a separate decision.
- Must work on macOS, Windows and Linux: use `path` for paths and `tree-kill` to stop processes.
- Code and identifiers in English. Files in `docs/` and communication with the user in Russian.
