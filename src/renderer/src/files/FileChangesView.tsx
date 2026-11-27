import { CircleHelp, Columns2, FolderOpen, Undo2 } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { DiffHunk } from '../../../shared/files';
import { commands, fileMention } from '../commands';
import { useChanges } from '../store/changes';
import { useLayout } from '../store/layout';
import { useSessions } from '../store/session';
import { Button, Dialog, IconButton, TabToolbar, Tooltip } from '../ui';
import { useTouches } from './useTouches';
import styles from './FileChangesView.module.css';

/** Longer diffs are cut; the full diff tab shows the rest. */
const MAX_LINES = 2000;

/** The session a request about this file goes to: the one that wrote it, else the current. */
function useTargetSession(path: string): string | null {
  const touches = useTouches();
  const sessions = useSessions((state) => state.sessions);
  const current = useLayout((state) => state.lastSessionTabId);
  const writer = touches.files
    .get(path)
    ?.filter((id) => sessions[id])
    .at(-1);
  return writer ?? (sessions[current] ? current : null);
}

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
  session,
  tracked,
}: {
  path: string;
  hunk: DiffHunk;
  lines: string[];
  session: string | null;
  tracked: boolean;
}) {
  const { t } = useTranslation();
  const range = hunkRange(hunk);
  const explain = () => {
    if (!session) return;
    const text = t('changes.prompt.explain', {
      file: fileMention(path),
      ...range,
      diff: hunk.lines.join('\n'),
    });
    commands.execute('session.ask', { id: session, text });
  };
  return (
    <div className={styles.hunk}>
      <div className={styles.hunkHeader}>
        <span>{t('changes.lines', range)}</span>
        <span className={styles.grow} />
        <Tooltip content={t('changes.explain')}>
          <IconButton aria-label={t('changes.explain')} disabled={!session} onClick={explain}>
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
    </div>
  );
}

/** The review of one file in a center tab: its hunks and what to do with them (D-113). */
export function FileChangesView({ path }: { path: string }) {
  const { t } = useTranslation();
  const file = useChanges((state) => state.files?.find((item) => item.path === path));
  const hunks = useChanges((state) => state.hunks[path]);
  const session = useTargetSession(path);
  const tracked = file?.status !== 'untracked';
  const slash = path.lastIndexOf('/');

  useEffect(() => useChanges.getState().watch(path), [path]);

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
        <Tooltip content={t('changes.openDiff')}>
          <IconButton
            aria-label={t('changes.openDiff')}
            onClick={() => commands.execute('projectFile.diff', { path })}
          >
            <Columns2 size={13} aria-hidden />
          </IconButton>
        </Tooltip>
      </TabToolbar>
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
              session={session}
              tracked={tracked}
            />
          ))}
        {total > MAX_LINES && <p className={styles.note}>{t('changes.cut')}</p>}
      </div>
      <div className={styles.footer}>
        <span className={styles.path} title={path}>
          {slash > 0 && <span className={styles.folder}>{path.slice(0, slash + 1)}</span>}
          <span className={styles.fileName}>{path.slice(slash + 1)}</span>
        </span>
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
