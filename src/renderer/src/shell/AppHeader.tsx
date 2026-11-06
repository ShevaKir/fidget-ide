import { Layers, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { commands } from '../commands';
import { NewSessionDialog } from '../session/NewSessionDialog';
import { selectWaitingCount, useSessions } from '../store/session';
import { Button, StatusDot } from '../ui';
import styles from './AppHeader.module.css';

interface AppHeaderProps {
  projectName: string;
  projectPath: string;
}

export function AppHeader({ projectName, projectPath }: AppHeaderProps) {
  const { t } = useTranslation();
  const waiting = useSessions(selectWaitingCount);
  const create = useSessions((state) => state.create);
  const [draftSession, setDraftSession] = useState<string | null>(null);

  return (
    <header className={styles.header}>
      <Layers size={18} className={styles.logo} aria-hidden />
      <span className={styles.name} title={projectPath}>
        {projectName}
      </span>
      <span className={styles.spacer} />
      {waiting > 0 && (
        <button
          type="button"
          className={styles.waiting}
          onClick={() => commands.execute('session.focusNextWaiting')}
        >
          <StatusDot status="waiting" />
          {t('session.waitingCount', { count: waiting })}
        </button>
      )}
      <Button onClick={() => setDraftSession(create())}>
        <Plus size={14} aria-hidden />
        {t('session.new')}
      </Button>
      {draftSession && (
        <NewSessionDialog sessionId={draftSession} onClose={() => setDraftSession(null)} />
      )}
    </header>
  );
}
