import { useTranslation } from 'react-i18next';
import { commands } from '../commands';
import { useSessions } from '../store/session';
import { Button, Dialog, Textarea } from '../ui';
import styles from './NewSessionDialog.module.css';
import { SessionControls } from './SessionControls';

interface NewSessionDialogProps {
  sessionId: string;
  onClose(): void;
}

export function NewSessionDialog({ sessionId, onClose }: NewSessionDialogProps) {
  const { t } = useTranslation();
  const draft = useSessions((state) => state.sessions[sessionId]?.draft ?? '');
  const setDraft = useSessions((state) => state.setDraft);
  const submit = useSessions((state) => state.submit);
  const discardIfEmpty = useSessions((state) => state.discardIfEmpty);

  function start() {
    if (draft.trim()) submit(sessionId);
    commands.execute('session.focus', { id: sessionId });
    onClose();
  }

  function cancel() {
    discardIfEmpty(sessionId);
    onClose();
  }

  return (
    <Dialog
      open
      title={t('session.new')}
      description={t('session.newDescription')}
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
    >
      <Textarea
        autoFocus
        rows={4}
        aria-label={t('session.promptLabel')}
        placeholder={t('session.promptPlaceholder')}
        value={draft}
        onChange={(event) => setDraft(sessionId, event.target.value)}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') start();
        }}
      />
      <div className={styles.footer}>
        <SessionControls sessionId={sessionId} />
        <Button variant="ghost" onClick={cancel}>
          {t('common.cancel')}
        </Button>
        <Button variant="primary" onClick={start}>
          {t('session.start')}
        </Button>
      </div>
    </Dialog>
  );
}
