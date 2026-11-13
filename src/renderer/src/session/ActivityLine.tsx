import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useShallow } from 'zustand/react/shallow';
import { useSessions } from '../store/session';
import { StatusDot } from '../ui';
import { currentActivity, type Activity } from './activity';
import styles from './ActivityLine.module.css';

const SECOND_MS = 1000;
/** When each turn started, by session and user message; survives switching tabs. */
const turnStarts = new Map<string, number>();

function fileName(target: string): string {
  return target.split(/[\\/]/).filter(Boolean).at(-1) ?? target;
}

function useActivityText(activity: Activity): string {
  const { t } = useTranslation();
  switch (activity.kind) {
    case 'tool': {
      const short = activity.verb === 'read' || activity.verb === 'edit';
      const target = short ? fileName(activity.target) : activity.target;
      return t(`activity.tool.${activity.verb}`, { tool: activity.tool, target }).trim();
    }
    case 'background':
      return t('activity.background', { count: activity.count });
    default:
      return t(`activity.${activity.kind}`);
  }
}

/** Remount per turn (key): the start is taken once, on the first render of the turn. */
function Elapsed({ turnKey }: { turnKey: string }) {
  const { t } = useTranslation();
  const [since] = useState(() => {
    const start = turnStarts.get(turnKey) ?? Date.now();
    turnStarts.set(turnKey, start);
    return start;
  });
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), SECOND_MS);
    return () => clearInterval(timer);
  }, []);
  const total = Math.max(0, Math.floor((now - since) / SECOND_MS));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return (
    <span className={styles.elapsed} aria-hidden>
      {minutes === 0
        ? t('activity.seconds', { seconds })
        : t('activity.minutes', { minutes, seconds: String(seconds).padStart(2, '0') })}
    </span>
  );
}

function ActivityRow({ activity, turnKey }: { activity: Activity; turnKey: string | null }) {
  const text = useActivityText(activity);
  return (
    <div className={styles.line} role="status">
      <StatusDot status={activity.kind === 'waiting' ? 'waiting' : 'running'} />
      <span className={styles.text}>{text}</span>
      {turnKey && <Elapsed key={turnKey} turnKey={turnKey} />}
    </div>
  );
}

/** What the agent is doing right now, above the prompt; empty while it is idle. */
export function ActivityLine({ sessionId }: { sessionId: string }) {
  // Flat fields: the store changes on every text delta, and a new object would re-render each time.
  const picked = useSessions(
    useShallow((state) => {
      const session = state.sessions[sessionId];
      const activity = session ? currentActivity(session) : null;
      const lastUser = session?.items.findLast((item) => item.kind === 'user');
      return {
        json: activity ? JSON.stringify(activity) : null,
        turnKey: session?.turnActive && lastUser ? `${sessionId}:${lastUser.id}` : null,
      };
    }),
  );
  if (!picked.json) return null;
  const activity = JSON.parse(picked.json) as Activity;
  return <ActivityRow activity={activity} turnKey={picked.turnKey} />;
}
