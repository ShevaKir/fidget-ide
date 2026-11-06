/** What a provider can report to the Inspector. The UI hides what is off. */
export interface AgentCapabilities {
  /** Used and total tokens, broken down by category. */
  contextBreakdown: boolean;
  /** Live checklist kept by the agent while it works. */
  taskList: boolean;
  /** Plan written in plan mode. */
  planDocument: boolean;
  /** Loaded instruction files and their size. */
  instructionFiles: boolean;
  /** Entries in the project's memory. */
  memoryEntries: boolean;
  /** Which rule or source decided a permission. */
  permissionReasons: boolean;
  /** Connection state of each MCP server. */
  mcpStatus: boolean;
  /** Each hook run with its result. */
  hookRuns: boolean;
  /** Settings files that failed to load. */
  settingsErrors: boolean;
  /** Cost and limits while a session is running. */
  liveUsage: boolean;
}
