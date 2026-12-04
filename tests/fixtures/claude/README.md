# Claude CLI fixtures

Recorded from real `claude` 2.1.318 sessions in a throwaway project, then scrubbed.
Each line is `{"dir":"in"|"out","msg":{...}}`: `in` was written to CLI stdin, `out` came from stdout.

| File | Covers |
|---|---|
| `simple-partial.jsonl` | One reply with `--include-partial-messages` |
| `multi-turn-allow.jsonl` | Several turns in one process, `can_use_tool` allow |
| `always-allow-interrupt-control.jsonl` | Applying permission suggestions, interrupt, `set_permission_mode`, `set_model` |
| `subagent-ask-user.jsonl` | Background subagent `task_*` events, `AskUserQuestion` |
| `deny-image-context.jsonl` | Deny with a message, image input, `/context` |
| `inspector-queries-hooks-memory.jsonl` | Inspector `control_request` queries, command and HTTP hooks, MCP status, a memory write, `/compact` |
| `permission-rules-diff-plan.jsonl` | Allow, ask and deny rules, broken settings file, `get_workspace_diff`, `get_plan` |
| `deny-rule-hook-mcp.jsonl` | 2.1.323: allow and deny rules from `--settings`, `tool_result_meta.permission_decision`, a failing `PreToolUse` hook, a failed MCP server, `list_permission_rules`, `get_hooks_listing` |
| `auto-mode-sandbox.jsonl` | 2.1.323: auto mode decisions (`reason_type: classifier`), a sandbox network violation and the retry |
| `send-now-in-turn.jsonl` | 2.1.332: a message sent with `priority: "next"` during `sleep`, joined to the same turn; `--replay-user-messages` echo. Lines are stdout and input, `stream_event` dropped |
| `send-now-after-turn.jsonl` | 2.1.332: the same while the model writes its final answer: the CLI starts the next turn itself. Input `uuid` set to the replayed one |
| `autocompact-window.jsonl` | 2.1.336: `get_context_usage` with no flag, `--autocompact 200000` and `--settings '{"autoCompactEnabled":false}'`. Only the answers; `memoryFiles`, `mcpTools` and other lists dropped |
| `task-tools.jsonl` | `TaskCreate`, `TaskUpdate`, `TaskList` under an explicit `--tools` list. Lines are stdout only |

The 0.2.0 recordings drop `stream_event` lines, repeated queries and the `get_status`, `get_skills_dialog` and `get_session_cost` replies; `get_settings` and `get_usage` are cut down.

Scrubbing removes paths, names, hook output and the `init` fields that list personal plugins and MCP servers. Never add raw logs from `~/.claude/projects`: they hold account IDs and full conversations.
