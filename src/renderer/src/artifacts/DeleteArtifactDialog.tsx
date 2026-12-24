import { useTranslation } from 'react-i18next';
import { commands } from '../commands';
import { useArtifacts } from '../store/artifacts';
import { Button, Dialog } from '../ui';
import styles from './ArtifactsWindow.module.css';

/** One for the whole window: a deletion starts from the list or from a card in the stream. */
export function DeleteArtifactDialog() {
  const { t } = useTranslation();
  const pending = useArtifacts((state) => state.pendingDelete);
  const cancel = useArtifacts((state) => state.cancelDelete);

  function confirm() {
    if (pending) void commands.executeAsync('artifact.delete', { url: pending.url });
    cancel();
  }

  return (
    <Dialog
      open={pending !== null}
      title={t('artifacts.deleteTitle')}
      description={t('artifacts.deleteBody', { title: pending?.title ?? '' })}
      onOpenChange={(open) => {
        if (!open) cancel();
      }}
    >
      <div className={styles.dialogActions}>
        <Button variant="ghost" onClick={cancel}>
          {t('common.cancel')}
        </Button>
        <Button variant="danger" onClick={confirm}>
          {t('artifacts.deleteConfirm')}
        </Button>
      </div>
    </Dialog>
  );
}
