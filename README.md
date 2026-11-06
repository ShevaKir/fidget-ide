# Fidget IDE

*Can't stop fidgeting with your agent.*

A desktop GUI for your installed Claude Code. The live agent session sits at the center of the screen, surrounded by tool windows for context, memory, permissions, MCP, changes and Git.

Fidget IDE is not a code editor. It is for giving an agent tasks, watching it work and reviewing the result.

> Fidget IDE is an independent open source project, not affiliated with Anthropic.

**Status:** early development, nothing to run yet.

## Planned features

- Multiple parallel Claude Code sessions in one window
- Permission requests and a "waiting for you" queue
- "Under the hood" panel: context, agent plan, memory, permissions, MCP, hooks, subagents
- Change review, diffs and basic Git
- Previews for images, Markdown, PDF, STL and SCAD
- English and Ukrainian UI

## Requirements

Claude Code installed and signed in. Platforms: macOS, Windows, Linux.

## Stack

Electron, TypeScript, React, Zustand, Radix UI, Monaco (diff), xterm.js, three.js.

## License

MIT
