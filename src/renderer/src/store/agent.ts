import { useEffect, useState } from 'react';
import { create } from 'zustand';
import type { AgentState } from '../../../shared/ipc';

/** Agent-wide state from main: the same in every window. */
export const useAgentState = create<AgentState>(() => ({
  limits: [],
  limitsUpdatedAt: null,
  globalInstructions: [],
  spend: null,
}));

let connected = false;

/** Subscribes once per window; later calls do nothing. */
export function connectAgentState(): void {
  if (connected) return;
  connected = true;
  window.fidget.onAgentStateChanged((state) => useAgentState.setState(state));
  void window.fidget.getAgentState().then((state) => useAgentState.setState(state));
}

const MINUTE_MS = 60_000;

/** The current time, updated every minute, for "updated N min ago" and expired limits. */
export function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), MINUTE_MS);
    return () => clearInterval(timer);
  }, []);
  return now;
}
