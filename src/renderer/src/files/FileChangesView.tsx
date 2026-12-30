import { CircleHelp, Columns2, FolderOpen, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DiffHunk } from '../../../shared/files';
import { commands } from '../commands';
import { AgentAnswer, useAgentAnswer } from '../explain/AgentAnswer';
import { answerLanguage } from '../explain/language';
import { useChanges } from '../store/changes';
import { Button, Dialog, IconButton, TabToolbar, Tooltip } from '../ui';
import { BinaryPreview } from './BinaryPreview';
import { hasDiff } from './preview';
import styles from './FileChangesView.module.css';

/** Longer diffs are cut; the full diff tab shows the rest. */
const MAX_LINES = 2000;

export function Counts({ added, removed }: { added: number; removed: number }) {
  return (
    <span className={styles.counts}>
      {added > 0 && <span className={styles.added}>+{added}</span>}
      {removed > 0 && <span className={styles.removed}>−{removed}</span>}
    </span>
  );
}

/** Lines of the file on disk that the hunk covers, context included. */
function hunkRange(hunk: DiffHunk): { start: number; end: number; count: number } {
  const start = Math.max(hunk.newStart, 1);
  const end = Math.max(start, hunk.newStart + hunk.newLines - 1);
  return { start, end, count: end - start + 1 };
}

function Hunk({
  path,
  hunk,
  lines,
  tracked,
}: {
  path: string;
  hunk: DiffHunk;
  lines: string[];
  tracked: boolean;
}) {
  const { t, i18n } = useTranslation();
  const range = hunkRange(hunk);
  // A one-shot question outside any session (D-142): the answer stays under the hunk.
  const explain = useAgentAnswer(() =>
    window.fidget.explainCode(
      path,
      [hunk.header, ...hunk.lines].join('\n'),
      answerLanguage(i18n.language),
    ),
  );
  return (
    <div className={styles.hunk}>
      <div className={styles.hunkHeader}>
        <span>{t('changes.lines', range)}</span>
        <span className={styles.grow} />
        <Tooltip content={t('changes.explain')}>
          <IconButton
            aria-label={t('changes.explain')}
            disabled={explain.answer.state === 'asking'}
            onClick={explain.start}
          >
            <CircleHelp size={13} aria-hidden />
          </IconButton>
        </Tooltip>
        {tracked && (
          <Tooltip content={t('changes.revertHunk')}>
            <IconButton
              aria-label={t('changes.revertHunk')}
              onClick={() => commands.execute('changes.revert', { path, hunk })}
            >
              <Undo2 size={13} aria-hidden />
            </IconButton>
          </Tooltip>
        )}
      </div>
      <pre className={styles.diff}>
        {lines.map((line, number) => (
          <span key={number} className={styles.line} data-kind={line[0]}>
            {line[0] === '\\' ? line : `${line[0]} ${line.slice(1)}`}
            {'\n'}
          </span>
        ))}
      </pre>
      <AgentAnswer answer={explain.answer} onClose={explain.clear} />
    </div>
  );
}

/** The review of one file in a center tab: its hunks and what to do with them (D-113). */
export function FileChangesView({ path }: { path: string }) {
  const { t } = useTranslation();
  const file = useChanges((state) => state.files?.find((item) => item.path === path));
  const hunks = useChanges((state) => state.hunks[path]);
  const tracked = file?.status !== 'untracked';
  const slash = path.lastIndexOf('/');
  // A picture, a PDF or a model has no lines to review: the file itself shows instead (D-173).
  const previewed = file !== undefined && file.status !== 'deleted' && !hasDiff(path);
  const [version, setVersion] = useState(0);
  const [info, setInfo] = useState<string | null>(null);

  useEffect(() => useChanges.getState().watch(path), [path]);
  useEffect(
    () =>
      window.fidget.onFilesChanged(({ paths }) => {
        const parent = slash > 0 ? path.slice(0, slash) : '';
        if (paths.includes(path) || paths.includes(parent)) setVersion((value) => value + 1);
      }),
    [path, slash],
  );

  const total = (hunks ?? []).reduce((sum, hunk) => sum + hunk.lines.length, 0);
  const shown = (hunks ?? []).map((hunk, index, all) => {
    const before = all.slice(0, index).reduce((sum, item) => sum + item.lines.length, 0);
    return { hunk, lines: hunk.lines.slice(0, Math.max(MAX_LINES - before, 0)) };
  });

  return (
    <div className={styles.view}>
      <TabToolbar
        label={t('changes.tab', { name: path.slice(slash + 1) })}
        start={
          <>
            {file && !file.binary && <Counts added={file.added} removed={file.removed} />}
            {file?.staged && <span className={styles.faint}>{t('changes.staged')}</span>}
          </>
        }
      >
        {file?.pending && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => commands.execute('changes.revert', { path })}
          >
            {t('changes.revert')}
          </Button>
        )}
        {hasDiff(path) && (
          <Tooltip content={t('changes.openDiff')}>
            <IconButton
              aria-label={t('changes.openDiff')}
              onClick={() => commands.execute('projectFile.diff', { path })}
            >
              <Columns2 size={13} aria-hidden />
            </IconButton>
          </Tooltip>
        )}
      </TabToolbar>
      {previewed ? (
        <div className={styles.preview}>
          <BinaryPreview path={path} version={version} onInfo={setInfo} />
        </div>
      ) : (
        <div className={styles.body}>
          {!file && <p className={styles.note}>{t('changes.none')}</p>}
          {file?.binary && <p className={styles.note}>{t('changes.binary')}</p>}
          {file?.pending && hunks?.length === 0 && !file.binary && (
            <p className={styles.note}>{t('changes.noText')}</p>
          )}
          {file && !file.pending && <p className={styles.note}>{t('changes.allStaged')}</p>}
          {shown
            .filter(({ lines }) => lines.length > 0)
            .map(({ hunk, lines }, index) => (
              <Hunk
                key={hunk.header + index}
                path={path}
                hunk={hunk}
                lines={lines}
                tracked={tracked}
              />
            ))}
          {total > MAX_LINES && <p className={styles.note}>{t('changes.cut')}</p>}
        </div>
      )}
      <div className={styles.footer}>
        <span className={styles.path} title={path}>
          {slash > 0 && <span className={styles.folder}>{path.slice(0, slash + 1)}</span>}
          <span className={styles.fileName}>{path.slice(slash + 1)}</span>
        </span>
        {previewed && info && <span className={styles.faint}>{info}</span>}
        <Tooltip content={t('files.reveal')}>
          <IconButton
            className={styles.reveal}
            aria-label={t('files.reveal')}
            onClick={() => commands.execute('projectFile.reveal', { path })}
          >
            <FolderOpen size={13} aria-hidden />
          </IconButton>
        </Tooltip>
      </div>
    </div>
  );
}

/** Asks before a revert from a changes tab or from a bar in the file view. */
export function RevertDialog() {
  const { t } = useTranslation();
  const pending = useChanges((state) => state.pendingRevert);
  const files = useChanges((state) => state.files);
  const file = files?.find((item) => item.path === pending?.path);
  const name = pending?.path.split('/').pop() ?? '';
  const untracked = file?.status === 'untracked';
  return (
    <Dialog
      open={pending !== null}
      title={
        pending?.hunk
          ? t('changes.revertHunkTitle', hunkRange(pending.hunk))
          : t('changes.revertTitle', { name })
      }
      description={
        untracked
          ? t('changes.revertNewBody')
          : file?.staged
            ? t('changes.revertStagedBody')
            : t('changes.revertBody')
      }
      onOpenChange={(open) => {
        if (!open) useChanges.getState().askRevert(null);
      }}
    >
      <div className={styles.dialogActions}>
        <Button variant="danger" onClick={() => void useChanges.getState().confirmRevert()}>
          {untracked ? t('changes.revertNewConfirm') : t('changes.revert')}
        </Button>
        <Button variant="ghost" onClick={() => useChanges.getState().askRevert(null)}>
          {t('common.cancel')}
        </Button>
      </div>
    </Dialog>
  );
}
