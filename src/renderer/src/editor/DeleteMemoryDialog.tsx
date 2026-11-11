import { useTranslation } from 'react-i18next';
import { Button, Dialog } from '../ui';
import styles from './DeleteMemoryDialog.module.css';

interface DeleteMemoryDialogProps {
  /** The entry's name; null keeps the dialog closed. */
  name: string | null;
  onConfirm(): void;
  onCancel(): void;
}

/** Deleting memory cannot be undone, so it always asks first. */
export function DeleteMemoryDialog({ name, onConfirm, onCancel }: DeleteMemoryDialogProps) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={name !== null}
      title={t('editor.deleteTitle')}
      description={t('editor.deleteBody', { name: name ?? '' })}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <div className={styles.actions}>
        <Button variant="danger" onClick={onConfirm}>
          {t('editor.deleteConfirm')}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      </div>
    </Dialog>
  );
}
