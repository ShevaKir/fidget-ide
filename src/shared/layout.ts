import { z } from 'zod';

const centerTab = z.object({
  id: z.string(),
  /**
   * `file` edits an agent file (D-083); `view` shows a project file read-only (D-105);
   * `changes` reviews the agent's edits of one file (D-113).
   */
  kind: z.enum(['welcome', 'session', 'kit', 'file', 'view', 'changes']),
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
export type CenterTab = z.infer<typeof centerTab>;

/** Returns null for missing or outdated data, so the caller falls back to defaults. */
export function parseLayout(value: unknown): Layout | null {
  const result = layoutSchema.safeParse(value);
  return result.success ? result.data : null;
}
