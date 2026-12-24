import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProjectArtifact } from '../../../shared/ipc';
import { commands } from '../commands';
import { useArtifacts } from '../store/artifacts';
import { useSessions } from '../store/session';
import { Button, CopyIconButton, Dialog, IconButton, SectionLabel } from '../ui';
import { ArtifactPicture } from './ArtifactPicture';
import styles from './ArtifactsWindow.module.css';

interface ArtifactRowProps {
  artifact: ProjectArtifact;
  onDelete(artifact: ProjectArtifact): void;
}

function ArtifactRow({ artifact, onDelete }: ArtifactRowProps) {
  const { t, i18n } = useTranslation();
  const { url, title, sessionId, updatedAt } = artifact;
  const deleting = useArtifacts((state) => state.deleting[url] === true);
  const error = useArtifacts((state) => state.errors[url]);
  // Null once the session is deleted from history: then there is nothing to open.
  const sessionTitle = useSessions((state) =>
    sessionId
      ? (state.sessions[sessionId]?.title ??
        state.history.find((item) => item.id === sessionId)?.title ??
        null)
      : null,
  );
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(updatedAt);

  return (
    <li className={styles.row} aria-busy={deleting}>
      <ArtifactPicture url={url} title={title} small />
      <div className={styles.line}>
        <button
          type="button"
          className={styles.title}
          title={t('artifacts.openNamed', { title })}
          onClick={() => commands.execute('link.open', { url })}
        >
          {title}
        </button>
        <div className={styles.actions}>
          <CopyIconButton
            label={t('artifacts.copyNamed', { title })}
            hint={t('artifacts.copyLink')}
            onCopy={() => commands.executeAsync('text.copy', { text: url })}
          />
          <IconButton
            aria-label={t('artifacts.deleteNamed', { title })}
            disabled={deleting}
            onClick={() => onDelete(artifact)}
          >
            <Trash2 size={13} aria-hidden />
          </IconButton>
        </div>
      </div>
      <div className={styles.subtitle}>
        {deleting ? (
          <span role="status">{t('artifacts.deleting')}</span>
        ) : (
          <>
            <span>{date}</span>
            {sessionId && sessionTitle && (
              <button
                type="button"
                className={styles.session}
                onClick={() => void commands.executeAsync('session.openPast', { id: sessionId })}
              >
                {sessionTitle}
              </button>
            )}
          </>
        )}
      </div>
      {error && (
        <div className={styles.error} role="alert">
          <span>{t('artifacts.deleteFailed', { error })}</span>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => void commands.executeAsync('artifact.hide', { url })}
          >
            {t('artifacts.hide')}
          </Button>
        </div>
      )}
    </li>
  );
}

/** Pages on claude.ai that sessions of this project made (D-169). */
export function ArtifactsWindow() {
  const { t } = useTranslation();
  const artifacts = useArtifacts((state) => state.artifacts);
  const loaded = useArtifacts((state) => state.loaded);
  const refresh = useArtifacts((state) => state.refresh);
  const [pending, setPending] = useState<ProjectArtifact | null>(null);

  useEffect(() => {
    // A session in a terminal may have made one since the project was opened.
    void refresh();
    void useSessions.getState().refreshHistory();
  }, [refresh]);

  function confirm() {
    if (pending) void commands.executeAsync('artifact.delete', { url: pending.url });
    setPending(null);
  }

  return (
    <div className={styles.window}>
      <SectionLabel>{t('artifacts.project')}</SectionLabel>
      {loaded && artifacts.length === 0 && <p className={styles.empty}>{t('artifacts.empty')}</p>}
      {artifacts.length > 0 && (
        <ul className={styles.list} aria-label={t('artifacts.project')}>
          {artifacts.map((artifact) => (
            <ArtifactRow key={artifact.url} artifact={artifact} onDelete={setPending} />
          ))}
        </ul>
      )}
      <Dialog
        open={pending !== null}
        title={t('artifacts.deleteTitle')}
        description={t('artifacts.deleteBody', { title: pending?.title ?? '' })}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        <div className={styles.dialogActions}>
          <Button variant="ghost" onClick={() => setPending(null)}>
            {t('common.cancel')}
          </Button>
          <Button variant="danger" onClick={confirm}>
            {t('artifacts.deleteConfirm')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
