import { Layers, Plus, SquareTerminal, Timer } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { commands } from '../commands';
import { NewSessionDialog } from '../session/NewSessionDialog';
import { selectWaitingCount, useSessions } from '../store/session';
import { Button, StatusDot, Tooltip } from '../ui';
import styles from './AppHeader.module.css';

interface AppHeaderProps {
  projectName: string;
  projectPath: string;
  /** A quick-session folder (D-167): named as such until the user keeps it. */
  scratch: boolean;
}

export function AppHeader({ projectName, projectPath, scratch }: AppHeaderProps) {
  const { t } = useTranslation();
  const waiting = useSessions(selectWaitingCount);
  const create = useSessions((state) => state.create);
  const [draftSession, setDraftSession] = useState<string | null>(null);
  const [temporary, setTemporary] = useState(scratch);

  return (
    <header className={styles.header}>
      <Layers size={18} className={styles.logo} aria-hidden />
      <span className={styles.name} title={projectPath}>
        {temporary ? t('scratch.title') : projectName}
      </span>
      {temporary && (
        <>
          <span className={styles.scratchNotice}>
            <Timer size={14} aria-hidden />
            {t('scratch.notice')}
          </span>
          <Tooltip content={t('scratch.keepHint')}>
            <Button
              variant="ghost"
              onClick={() => void window.fidget.keepScratch().then(() => setTemporary(false))}
            >
              {t('scratch.keep')}
            </Button>
          </Tooltip>
        </>
      )}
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
      <span className={styles.create}>
        <Tooltip content={t('terminal.newHint')}>
          <Button onClick={() => commands.execute('terminal.new')}>
            <SquareTerminal size={14} aria-hidden />
            {t('terminal.new')}
          </Button>
        </Tooltip>
        <Button onClick={() => setDraftSession(create())}>
          <Plus size={14} aria-hidden />
          {t('session.new')}
        </Button>
      </span>
      {draftSession && (
        <NewSessionDialog sessionId={draftSession} onClose={() => setDraftSession(null)} />
      )}
    </header>
  );
}
