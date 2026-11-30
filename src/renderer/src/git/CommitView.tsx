import { Copy, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CommitDetails, CommitFile } from '../../../shared/git';
import { commands } from '../commands';
import { AgentAnswer, useAgentAnswer } from '../explain/AgentAnswer';
import { answerLanguage } from '../explain/language';
import { Counts } from '../files/FileChangesView';
import { DiffView } from '../files/DiffView';
import { Button, IconButton, Loading, Segmented, TabToolbar, Tooltip } from '../ui';
import styles from './CommitView.module.css';

type DiffLayout = 'sideBySide' | 'unified';

function FileRow({
  file,
  selected,
  onSelect,
}: {
  file: CommitFile;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t } = useTranslation();
  const slash = file.path.lastIndexOf('/');
  return (
    <li>
      <button
        type="button"
        className={styles.file}
        aria-pressed={selected}
        title={file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}
        onClick={onSelect}
      >
        <span className={styles.path}>
          {slash > 0 && <span className={styles.folder}>{file.path.slice(0, slash + 1)}</span>}
          <span className={styles.name}>{file.path.slice(slash + 1)}</span>
        </span>
        {file.oldPath && (
          <span className={styles.renamed}>{t('commit.renamedFrom', { path: file.oldPath })}</span>
        )}
        {file.added === null ? (
          <span className={styles.faint}>{t('commit.binary')}</span>
        ) : (
          <Counts added={file.added} removed={file.removed ?? 0} />
        )}
      </button>
    </li>
  );
}

/** One commit in a center tab (0.3.9, D-124): message, author, files and the diff of each. */
export function CommitView({ hash }: { hash: string }) {
  const { t, i18n } = useTranslation();
  const [commit, setCommit] = useState<CommitDetails | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<CommitFile | null>(null);
  const [layout, setLayout] = useState<DiffLayout>('sideBySide');
  // A one-shot question outside any session (D-142): the answer stays in the tab.
  const explain = useAgentAnswer(() =>
    window.fidget.explainCommit(hash, answerLanguage(i18n.language)),
  );

  useEffect(() => {
    let live = true;
    window.fidget.getCommit(hash).then(
      (details) => {
        if (!live) return;
        setCommit(details);
        setSelected(details.files[0] ?? null);
      },
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [hash]);

  if (failed) return <p className={styles.note}>{t('commit.missing')}</p>;
  if (!commit) return <Loading />;

  const date = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(commit.date));
  const added = commit.files.reduce((sum, file) => sum + (file.added ?? 0), 0);
  const removed = commit.files.reduce((sum, file) => sum + (file.removed ?? 0), 0);
  const parents = commit.parents.map((parent) => parent.slice(0, 7)).join(', ');

  return (
    <div className={styles.view}>
      <TabToolbar
        label={t('commit.tab', { hash: commit.hash.slice(0, 7) })}
        start={
          <>
            <span className={styles.faint}>
              {t('commit.files', { count: commit.files.length })}
            </span>
            <Counts added={added} removed={removed} />
          </>
        }
      >
        <Button
          size="sm"
          variant="ghost"
          disabled={explain.answer.state === 'asking'}
          onClick={explain.start}
        >
          <Sparkles size={13} aria-hidden />
          {t('commit.explain')}
        </Button>
      </TabToolbar>
      <div className={styles.top}>
        <h2 className={styles.subject}>{commit.subject}</h2>
        {commit.body && <p className={styles.body}>{commit.body}</p>}
        <dl className={styles.meta}>
          <dt>{t('commit.author')}</dt>
          <dd title={commit.email}>{commit.author}</dd>
          <dt>{t('commit.date')}</dt>
          <dd>{date}</dd>
          <dt>{t('commit.hash')}</dt>
          <dd className={styles.hashRow}>
            <span className={styles.mono}>{commit.hash}</span>
            <Tooltip content={t('commit.copyHash')}>
              <IconButton
                aria-label={t('commit.copyHash')}
                onClick={() => commands.execute('git.copyHash', { hash: commit.hash })}
              >
                <Copy size={12} aria-hidden />
              </IconButton>
            </Tooltip>
          </dd>
          <dt>{t('commit.parents')}</dt>
          <dd className={commit.parents.length > 0 ? styles.mono : undefined}>
            {commit.parents.length === 0
              ? t('commit.root')
              : commit.parents.length > 1
                ? t('commit.merge', { parents })
                : parents}
          </dd>
        </dl>
        <AgentAnswer answer={explain.answer} onClose={explain.clear} />
        {commit.files.length === 0 ? (
          <p className={styles.note}>{t('commit.noFiles')}</p>
        ) : (
          <ul className={styles.files} aria-label={t('commit.fileList')}>
            {commit.files.map((file) => (
              <FileRow
                key={file.path}
                file={file}
                selected={file.path === selected?.path}
                onSelect={() => setSelected(file)}
              />
            ))}
          </ul>
        )}
      </div>
      {selected && (
        <div className={styles.diff}>
          <div className={styles.diffBar}>
            <span className={styles.diffName} title={selected.path}>
              {selected.path}
            </span>
            <Segmented<DiffLayout>
              label={t('files.diff.layout')}
              value={layout}
              options={[
                { value: 'sideBySide', label: t('files.diff.sideBySide') },
                { value: 'unified', label: t('files.diff.unified') },
              ]}
              onChange={setLayout}
            />
          </div>
          <DiffView
            key={selected.path}
            path={selected.path}
            version={0}
            sideBySide={layout === 'sideBySide'}
            load={() =>
              window.fidget.getCommitFileVersions(commit.hash, selected.path, selected.oldPath)
            }
            same={t('commit.sameText')}
          />
        </div>
      )}
    </div>
  );
}
