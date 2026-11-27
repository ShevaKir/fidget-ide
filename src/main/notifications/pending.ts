/** Permission requests and questions that wait for the user, across all windows. */
export class PendingRequests {
  /** Insertion order: the oldest waiting session comes first. */
  private readonly bySession = new Map<string, Set<string>>();

  add(sessionId: string, requestId: string): void {
    const requests = this.bySession.get(sessionId) ?? new Set<string>();
    requests.add(requestId);
    this.bySession.set(sessionId, requests);
  }

  remove(sessionId: string, requestId: string): void {
    const requests = this.bySession.get(sessionId);
    requests?.delete(requestId);
    if (requests?.size === 0) this.bySession.delete(sessionId);
  }

  clearSession(sessionId: string): void {
    this.bySession.delete(sessionId);
  }

  count(): number {
    let total = 0;
    for (const requests of this.bySession.values()) total += requests.size;
    return total;
  }

  oldestSession(): string | undefined {
    return this.bySession.keys().next().value;
  }
}
