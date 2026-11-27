/** What the CLI's sessions cost today, summed in main. An estimate on a subscription. */
export interface DailySpend {
  /** Local calendar day, `YYYY-MM-DD`. */
  day: string;
  costUsd: number;
}

export function localDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** A new day starts from zero. */
export function addSpend(spend: DailySpend | null, deltaUsd: number, now: Date): DailySpend {
  const day = localDay(now);
  const base = spend?.day === day ? spend.costUsd : 0;
  return { day, costUsd: base + deltaUsd };
}

export function spendToday(spend: DailySpend | null, now: Date): number {
  return spend?.day === localDay(now) ? spend.costUsd : 0;
}

/**
 * The CLI reports a running total per session, and a resumed session keeps its old total.
 * Only the growth since the last report is new spending.
 */
export class SessionCosts {
  private readonly last = new Map<string, number>();

  /** The total the session had before this process: from history on resume, else zero. */
  start(sessionId: string, baselineUsd: number): void {
    if (!this.last.has(sessionId)) this.last.set(sessionId, baselineUsd);
  }

  /** Returns the new spending in this report. */
  report(sessionId: string, totalUsd: number): number {
    const previous = this.last.get(sessionId) ?? 0;
    this.last.set(sessionId, totalUsd);
    return Math.max(0, totalUsd - previous);
  }
}
