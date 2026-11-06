export interface RecentEntry {
  path: string;
  lastOpenedAt: number;
}

const MAX_RECENTS = 20;

/** Moves `path` to the top, keeping the list short. */
export function touchRecent(recents: RecentEntry[], path: string, now: number): RecentEntry[] {
  const others = recents.filter((entry) => entry.path !== path);
  return [{ path, lastOpenedAt: now }, ...others].slice(0, MAX_RECENTS);
}

export function removeRecent(recents: RecentEntry[], path: string): RecentEntry[] {
  return recents.filter((entry) => entry.path !== path);
}
