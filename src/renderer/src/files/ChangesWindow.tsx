import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ChangedFile } from '../../../shared/files';
import { commands } from '../commands';
import { CHANGES_TAB_PREFIX, useChanges } from '../store/changes';
import { useLayout } from '../store/layout';
import { VIEW_TAB_PREFIX } from '../store/tree';
import { SectionLabel, Segmented } from '../ui';
import { Counts } from './FileChangesView';
import { FileIcon } from './FileIcon';
import { statusLetter } from './status';
import { useTouches } from './useTouches';
import styles from './ChangesWindow.module.css';

type Scope = 'session' | 'all';

function FileRow({ file, selected }: { file: ChangedFile; selected: boolean }) {
  const { t } = useTranslation();
  const slash = file.path.lastIndexOf('/');
  const name = file.path.slice(slash + 1);
  return (
    <button
      type="button"
      className={styles.row}
      aria-pressed={selected}
      title={file.path}
      onClick={() => commands.execute('changes.open', { path: file.path })}
      onDoubleClick={() => {
        // The first click already opened the review; a double click goes on to the diff.
        commands.execute('projectFile.diff', { path: file.path });
        commands.execute('tab.pin', { id: `${VIEW_TAB_PREFIX}${file.path}` });
      }}
    >
      <span className={styles.letter} data-git={file.status}>
        {statusLetter[file.status]}
      </span>
      <FileIcon name={name} kind="file" />
      <span className={styles.name}>
        {name}
        {slash > 0 && <span className={styles.folder}>{file.path.slice(0, slash)}</span>}
      </span>
      {file.staged && <span className={styles.staged}>{t('changes.staged')}</span>}
      {file.binary ? (
        <span className={styles.binary}>{t('changes.binary')}</span>
      ) : (
        <Counts added={file.added} removed={file.removed} />
      )}
    </button>
  );
}

/** Files the agent changed; a click opens the review of one in a tab (0.2.5, D-113). */
export function ChangesWindow() {
  const { t } = useTranslation();
  const files = useChanges((state) => state.files);
  const activeTab = useLayout((state) => state.activeTabId);
  const error = useChanges((state) => state.error);
  const sessionId = useLayout((state) => state.lastSessionTabId);
  const touches = useTouches();
  const [scope, setScope] = useState<Scope>('session');

  const sessionFiles = useMemo(
    () => (files ?? []).filter((file) => touches.files.get(file.path)?.includes(sessionId)),
    [files, touches, sessionId],
  );
  const bySession = scope === 'session' && sessionFiles.length > 0;
  const shown = bySession ? sessionFiles : (files ?? []);
  const added = shown.reduce((sum, file) => sum + file.added, 0);
  const removed = shown.reduce((sum, file) => sum + file.removed, 0);

  return (
    <div className={styles.window}>
      <div className={styles.header}>
        <SectionLabel>{t('toolWindow.changes')}</SectionLabel>
        <Counts added={added} removed={removed} />
        {sessionFiles.length > 0 && (
          <span className={styles.scope}>
            <Segmented<Scope>
              label={t('changes.scope')}
              value={bySession ? 'session' : 'all'}
              options={[
                { value: 'session', label: t('changes.scopeSession') },
                { value: 'all', label: t('changes.scopeAll') },
              ]}
              onChange={setScope}
            />
          </span>
        )}
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {t('files.failed', { message: error })}
          <button
            type="button"
            className={styles.dismiss}
            onClick={() => useChanges.getState().clearError()}
          >
            {t('common.close')}
          </button>
        </p>
      )}
      <div className={styles.scroll}>
        {files === null && <p className={styles.note}>{t('changes.noGit')}</p>}
        {files && shown.length === 0 && <p className={styles.note}>{t('changes.none')}</p>}
        {shown.length > 0 && (
          <div className={styles.list} role="list" aria-label={t('toolWindow.changes')}>
            {shown.map((file) => (
              <div key={file.path} role="listitem">
                <FileRow file={file} selected={activeTab === `${CHANGES_TAB_PREFIX}${file.path}`} />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
