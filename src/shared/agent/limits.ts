import type { RateLimitWindow } from './events';

/** From here the status bar shows a label (D-086). */
export const LIMIT_WARNING_PERCENT = 80;

/** One report may carry a single window; the other one keeps its last value. */
export function mergeLimits(old: RateLimitWindow[], next: RateLimitWindow[]): RateLimitWindow[] {
  return [...old.filter((item) => !next.some((fresh) => fresh.id === item.id)), ...next].sort(
    (a, b) => a.id.localeCompare(b.id),
  );
}

/** A window past its reset time starts again from zero, whatever was stored. */
export function currentLimit(window: RateLimitWindow, now: number): RateLimitWindow {
  if (window.resetsAt === null || Date.parse(window.resetsAt) > now) return window;
  return { ...window, percent: 0, resetsAt: null };
}

/** The fullest window at or above the warning level, if any. */
export function limitWarning(limits: RateLimitWindow[], now: number): RateLimitWindow | null {
  return (
    limits
      .map((window) => currentLimit(window, now))
      .filter((window) => window.percent >= LIMIT_WARNING_PERCENT)
      .sort((a, b) => b.percent - a.percent)[0] ?? null
  );
}
