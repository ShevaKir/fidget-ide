import { z } from 'zod';

const centerTab = z.object({
  id: z.string(),
  /**
   * `file` edits an agent file (D-083); `view` shows a project file read-only (D-105);
   * `changes` reviews the agent's edits of one file (D-113); `history` is the git log (D-123);
   * `terminal` is a shell, never restored after a restart (D-126); `settings` is the app's settings (D-133);
   * `decisions` lists one session's permission decisions (D-140); `commit` shows one git commit (0.3.9).
   */
  kind: z.enum([
    'welcome',
    'session',
    'kit',
    'file',
    'view',
    'changes',
    'history',
    'terminal',
    'settings',
    'decisions',
    'commit',
  ]),
});

export const layoutSchema = z.object({
  openTools: z.object({
    left: z.array(z.string()),
    right: z.array(z.string()),
  }),
  /** Panel sizes saved per set of open panels. */
  panelLayouts: z.record(z.string(), z.string()),
  tabs: z.array(centerTab),
  activeTabId: z.string(),
});

export type Layout = z.infer<typeof layoutSchema>;

/** Which side each tool window sits on and in what order, set by dragging (D-116). */
export const toolPlacementSchema = z.object({
  left: z.array(z.string().max(100)).max(50),
  right: z.array(z.string().max(100)).max(50),
});

export type ToolPlacement = z.infer<typeof toolPlacementSchema>;

export function parseToolPlacement(value: unknown): ToolPlacement | null {
  const result = toolPlacementSchema.safeParse(value);
  return result.success ? result.data : null;
}
export type CenterTab = z.infer<typeof centerTab>;

/** Returns null for missing or outdated data, so the caller falls back to defaults. */
export function parseLayout(value: unknown): Layout | null {
  const result = layoutSchema.safeParse(value);
  return result.success ? result.data : null;
}
