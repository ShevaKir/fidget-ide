import { useMemo } from 'react';
import { useProjectRoot } from '../store/project';
import { useSessions } from '../store/session';
import type { Status } from '../ui';
import { indexTouches, touchedFiles, type Touches } from './touches';

/** Which open sessions of this window wrote which project files. */
export function useTouches(): Touches {
  const root = useProjectRoot();
  const sessions = useSessions((state) => state.sessions);
  return useMemo(
    () =>
      indexTouches(
        Object.values(sessions).map((session) => ({
          id: session.id,
          files: touchedFiles(root, session.items),
        })),
      ),
    [root, sessions],
  );
}

export interface SessionMark {
  title: string | null;
  status: Status;
}

/** Title and dot color of each open session, for marks on files. */
export function useSessionMarks(): Record<string, SessionMark> {
  const sessions = useSessions((state) => state.sessions);
  return useMemo(
    () =>
      Object.fromEntries(
        Object.values(sessions).map((session) => [
          session.id,
          { title: session.title, status: session.status === 'idle' ? 'done' : session.status },
        ]),
      ),
    [sessions],
  );
}
