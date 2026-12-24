import {
  Ellipsis,
  ExternalLink,
  FileCode,
  Folder,
  MessageSquare,
  MessageSquarePlus,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { commands } from '../commands';
import { findArtifact, useArtifacts } from '../store/artifacts';
import { useSessions } from '../store/session';
import { Button, CopyIconButton, IconButton, Menu, MenuItem, Tooltip } from '../ui';
import { ArtifactPicture } from './ArtifactPicture';
import styles from './ArtifactTile.module.css';

interface ArtifactTileProps {
  url: string;
  title: string;
  version?: number | undefined;
  /** What happened to the page and when, in one line. */
  facts: string;
  /** The session to name and to open from here. */
  madeIn?: string | undefined;
  /** Where the link goes; without it, to the session the user last worked in. */
  addTo?: string;
  deleted?: boolean;
  /** The larger form for the session stream. */
  wide?: boolean;
}

/** An artifact in the window and in the stream; a click anywhere else on it opens the page (D-171). */
export function ArtifactTile({
  url,
  title,
  version,
  facts,
  madeIn,
  addTo,
  deleted = false,
  wide = false,
}: ArtifactTileProps) {
  const { t } = useTranslation();
  // Absent for a deleted page and for one taken off the list.
  const record = useArtifacts((state) => findArtifact(state, url));
  const inProject = useArtifacts((state) => state.artifacts.some((item) => item.url === url));
  const deleting = useArtifacts((state) => state.deleting[url] === true);
  const error = useArtifacts((state) => state.errors[url]);
  // Null once the session is deleted from history: then there is nothing to open.
  const sessionTitle = useSessions((state) =>
    madeIn
      ? (state.sessions[madeIn]?.title ??
        state.history.find((item) => item.id === madeIn)?.title ??
        null)
      : null,
  );
  const file = record?.file;

  return (
    <div className={styles.tile}>
      <div
        className={styles.card}
        data-wide={wide}
        data-deleted={deleted}
        data-deleting={deleting}
        aria-busy={deleting}
      >
        <ArtifactPicture url={url} title={title} version={version} deleted={deleted} />
        <div className={styles.body}>
          {deleted ? (
            <span className={styles.title}>
              <span>{title}</span>
            </span>
          ) : (
            <Tooltip content={t('artifacts.openNamed', { title })}>
              <button
                type="button"
                className={`${styles.title} ${styles.open}`}
                aria-label={t('artifacts.openNamed', { title })}
                onClick={() => commands.execute('link.open', { url })}
              >
                <span>{title}</span>
                <ExternalLink size={12} aria-hidden />
              </button>
            </Tooltip>
          )}
          {deleting ? (
            <span className={styles.facts} role="status">
              {t('artifacts.deleting')}
            </span>
          ) : (
            <span className={styles.facts}>{facts}</span>
          )}
          {file && !deleted && (
            <Tooltip content={file}>
              <button
                type="button"
                className={styles.link}
                aria-label={t('artifacts.openFile', { file })}
                onClick={() => commands.execute('projectFile.view', { path: file })}
              >
                <FileCode size={12} aria-hidden />
                <span>{file.slice(file.lastIndexOf('/') + 1)}</span>
              </button>
            </Tooltip>
          )}
          {record?.project && (
            <span className={styles.link}>
              <Folder size={12} aria-hidden />
              <span>{record.project}</span>
            </span>
          )}
          {madeIn && sessionTitle && (
            <Tooltip content={t('artifacts.openSession', { title: sessionTitle })}>
              <button
                type="button"
                className={styles.link}
                aria-label={t('artifacts.openSession', { title: sessionTitle })}
                onClick={() => void commands.executeAsync('session.openPast', { id: madeIn })}
              >
                <MessageSquare size={12} aria-hidden />
                <span>{sessionTitle}</span>
              </button>
            </Tooltip>
          )}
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
          {!deleted && (
            <div className={styles.actions}>
              <Button
                size="sm"
                className={styles.add}
                aria-label={t('artifacts.addToSessionNamed', { title })}
                disabled={deleting}
                onClick={() =>
                  commands.execute('artifact.addToSession', {
                    url,
                    ...(addTo ? { sessionId: addTo } : {}),
                  })
                }
              >
                <MessageSquarePlus size={12} aria-hidden />
                <span>{t('artifacts.addToSession')}</span>
              </Button>
              <CopyIconButton
                label={t('artifacts.copyNamed', { title })}
                hint={t('artifacts.copyLink')}
                onCopy={() => commands.executeAsync('text.copy', { text: url })}
              />
              {record && (
                <Menu
                  trigger={
                    <IconButton
                      aria-label={t('artifacts.moreNamed', { title })}
                      disabled={deleting}
                    >
                      <Ellipsis size={14} aria-hidden />
                    </IconButton>
                  }
                >
                  <MenuItem
                    onSelect={() =>
                      void commands.executeAsync(
                        inProject ? 'artifact.removeFromProject' : 'artifact.addToProject',
                        { url },
                      )
                    }
                  >
                    {t(inProject ? 'artifacts.removeFromProject' : 'artifacts.addToProject')}
                  </MenuItem>
                  <MenuItem onSelect={() => commands.execute('artifact.askDelete', { url })}>
                    {t('artifacts.delete')}
                  </MenuItem>
                </Menu>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
