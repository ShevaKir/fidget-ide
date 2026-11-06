import { Layers, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commands } from '../commands';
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
      <Button onClick={() => commands.execute('session.new')}>
        <Plus size={14} aria-hidden />
        {t('session.new')}
      </Button>
    </header>
  );
}
