import { z } from 'zod';

/** The CLI refuses a smaller window and exits (research, claude-cli.md). */
export const MIN_AUTOCOMPACT_WINDOW = 100_000;
const MAX_AUTOCOMPACT_WINDOW = 10_000_000;

export const AUTOCOMPACT_PRESETS = [200_000, 400_000, 1_000_000] as const;

/**
 * The project's choice (D-151). `auto` passes nothing, so the CLI keeps its own setting;
 * `off` turns auto-compaction off for the session.
 */
export const autocompactWindowSchema = z.union([
  z.literal('auto'),
  z.literal('off'),
  z.number().int().min(MIN_AUTOCOMPACT_WINDOW).max(MAX_AUTOCOMPACT_WINDOW),
]);

export type AutocompactWindow = z.infer<typeof autocompactWindowSchema>;

/**
 * What decided the window: the CLI's tuned default, the model's whole window, a size the
 * user chose, or `CLAUDE_CODE_AUTO_COMPACT_WINDOW`, which overrides any choice.
 */
export type AutocompactSource = 'auto' | 'model' | 'custom' | 'environment';

export interface AutocompactInfo {
  enabled: boolean;
  /** Tokens at which the agent compacts; null when it never will. */
  threshold: number | null;
  source: AutocompactSource;
}
