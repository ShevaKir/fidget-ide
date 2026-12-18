import { z } from 'zod';

/** A quick-session folder (D-167) and when it was last used, by its absolute path. */
export type ScratchRecords = Record<string, { lastActiveAt: number }>;

const scratchSchema = z.record(z.string(), z.object({ lastActiveAt: z.number() }));

/** A broken value forgets the folders: nothing outside the list is ever deleted. */
export function parseScratch(value: unknown): ScratchRecords {
  const parsed = scratchSchema.safeParse(value);
  return parsed.success ? parsed.data : {};
}
