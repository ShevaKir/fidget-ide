import { sessionProblems } from '../../../shared/agent/permissions';
import { useLayout } from '../store/layout';
import { useSessions } from '../store/session';

/** A file tab belongs to the session it was opened from, so the window stays on that session. */
export function useOverviewSessionId(): string {
  return useLayout((state) => {
    const active = state.tabs.find((tab) => tab.id === state.activeTabId);
    return active?.kind === 'file' ? state.lastSessionTabId : state.activeTabId;
  });
}

/** Red dot on the window's button while the shown session has problems (spec 4.4). */
export function useOverviewIndicator(): 'error' | undefined {
  const sessionId = useOverviewSessionId();
  const count = useSessions((state) => {
    const session = state.sessions[sessionId];
    return session ? sessionProblems(session).length : 0;
  });
  return count > 0 ? 'error' : undefined;
}
