import { useTranslation } from 'react-i18next';
import { TERMINAL_TAB_PREFIX, useTerminals } from '../store/terminals';
import { Button, Dialog } from '../ui';
import styles from './CloseTerminalDialog.module.css';

/** Asks before closing a terminal where a program still runs (D-126). */
export function CloseTerminalDialog() {
  const { t } = useTranslation();
  const pending = useTerminals((state) => state.pendingClose);
  const terminals = useTerminals((state) => state.terminals);
  const title = pending ? (terminals[pending.slice(TERMINAL_TAB_PREFIX.length)]?.title ?? '') : '';
  return (
    <Dialog
      open={pending !== null}
      title={t('terminal.closeTitle')}
      description={t('terminal.closeBody', { program: title })}
      onOpenChange={(open) => {
        if (!open) useTerminals.getState().cancelClose();
      }}
    >
      <div className={styles.actions}>
        <Button variant="danger" onClick={() => useTerminals.getState().confirmClose()}>
          {t('terminal.closeConfirm')}
        </Button>
        <Button variant="ghost" onClick={() => useTerminals.getState().cancelClose()}>
          {t('common.cancel')}
        </Button>
      </div>
    </Dialog>
  );
}
