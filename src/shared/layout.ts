import { z } from 'zod';

const centerTab = z.object({
  id: z.string(),
  kind: z.enum(['welcome', 'session', 'kit', 'file']),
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
