import { ChevronDown, ChevronRight, Minus, Plus, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ChangedFile, GitFileStatus } from '../../../shared/files';
import { commands } from '../commands';
import { CHANGES_TAB_PREFIX, useChanges } from '../store/changes';
import { useLayout } from '../store/layout';
import { VIEW_TAB_PREFIX } from '../store/tree';
import { Button, IconButton, SectionLabel, Textarea, Tooltip } from '../ui';
import { Counts } from './FileChangesView';
import { FileIcon } from './FileIcon';
import { statusLetter } from './status';
import styles from './ChangesWindow.module.css';

type Side = 'staged' | 'pending';
type Kind = 'conflicted' | 'new' | 'modified' | 'deleted';

/** Kinds in the order they show: conflicts need action, then edits, new and deleted files (D-159). */
const KINDS: Kind[] = ['conflicted', 'modified', 'new', 'deleted'];

/** A list title that hides and shows the list under it. */
function Toggle({
  id,
  className,
  label,
  count,
}: {
  id: string;
  className: string | undefined;
  label: string;
  count: number;
}) {
  const open = !useChanges((state) => state.collapsed[id]);
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <button
      type="button"
      className={className}
      aria-expanded={open}
      onClick={() => useChanges.getState().toggleCollapsed(id)}
    >
      <Chevron size={12} aria-hidden />
      <span>{label}</span>
      <span className={styles.count}>{count}</span>
    </button>
  );
}

const kindOf: Record<GitFileStatus, Kind> = {
  conflicted: 'conflicted',
  added: 'new',
  untracked: 'new',
  modified: 'modified',
  renamed: 'modified',
  deleted: 'deleted',
};

function FileRow({ file, side, selected }: { file: ChangedFile; side: Side; selected: boolean }) {
  const { t } = useTranslation();
  const slash = file.path.lastIndexOf('/');
  const name = file.path.slice(slash + 1);
  const counts = side === 'staged' ? file.stagedCounts : file.pendingCounts;
  const action =
    side === 'staged' ? t('changes.unstageFile', { name }) : t('changes.stageFile', { name });
  return (
    <div role="listitem" className={styles.item}>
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
        {file.binary ? (
          <span className={styles.binary}>{t('changes.binary')}</span>
        ) : (
          <Counts added={counts.added} removed={counts.removed} />
        )}
      </button>
      <Tooltip content={action}>
        <IconButton
          className={styles.action}
          aria-label={action}
          onClick={() =>
            commands.execute('changes.stage', { paths: [file.path], staged: side === 'pending' })
          }
        >
          {side === 'staged' ? <Minus size={13} aria-hidden /> : <Plus size={13} aria-hidden />}
        </IconButton>
      </Tooltip>
    </div>
  );
}

/** One of the two lists: what is in the git index and what is not yet (D-117), by kind (D-159). */
function Group({
  side,
  files,
  activeTab,
}: {
  side: Side;
  files: ChangedFile[];
  activeTab: string | null;
}) {
  const { t } = useTranslation();
  const label = t(side === 'staged' ? 'changes.stagedList' : 'changes.pendingList');
  const all = t(side === 'staged' ? 'changes.unstageAll' : 'changes.stageAll');
  const collapsed = useChanges((state) => state.collapsed);
  return (
    <section className={styles.group} aria-label={label}>
      <div className={styles.groupHeader}>
        <Toggle id={side} className={styles.groupLabel} label={label} count={files.length} />
        <Tooltip content={all}>
          <IconButton
            className={styles.groupAction}
            aria-label={all}
            onClick={() =>
              commands.execute('changes.stage', {
                paths: files.map((file) => file.path),
                staged: side === 'pending',
              })
            }
          >
            {side === 'staged' ? <Minus size={13} aria-hidden /> : <Plus size={13} aria-hidden />}
          </IconButton>
        </Tooltip>
      </div>
      {!collapsed[side] && (
        <div className={styles.kinds} role="list" aria-label={label}>
          {KINDS.map((kind) => {
            const own = files.filter((file) => kindOf[file.status] === kind);
            if (own.length === 0) return null;
            const name = t(`changes.kind.${kind}`);
            return (
              <div key={kind} role="listitem">
                <Toggle
                  id={`${side}:${kind}`}
                  className={styles.kindHeader}
                  label={name}
                  count={own.length}
                />
                {!collapsed[`${side}:${kind}`] && (
                  <div className={styles.list} role="list" aria-label={name}>
                    {own.map((file) => (
                      <FileRow
                        key={file.path}
                        file={file}
                        side={side}
                        selected={activeTab === `${CHANGES_TAB_PREFIX}${file.path}`}
                      />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

/** A message and the two ways to commit: by hand or by the agent (D-117). */
function CommitBox({ files, session }: { files: ChangedFile[]; session: string | null }) {
  const { t } = useTranslation();
  const message = useChanges((state) => state.message);
  const writing = useChanges((state) => state.writingMessage);
  const count = files.filter((file) => file.staged).length;
  const canCommit = count > 0 && message.trim() !== '';
  return (
    <div className={styles.commit}>
      <div className={styles.messageBox}>
        <Textarea
          className={styles.message}
          aria-label={t('changes.commit.message')}
          placeholder={t(writing ? 'changes.commit.writing' : 'changes.commit.message')}
          rows={3}
          value={message}
          disabled={writing}
          onChange={(event) => useChanges.getState().setMessage(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && canCommit) {
              event.preventDefault();
              commands.execute('changes.commit');
            }
          }}
        />
        <Tooltip content={t('changes.commit.write')}>
          <IconButton
            className={styles.write}
            aria-label={t('changes.commit.write')}
            aria-busy={writing}
            disabled={writing}
            onClick={() => commands.execute('changes.writeMessage')}
          >
            <Sparkles size={13} aria-hidden className={writing ? styles.spin : undefined} />
          </IconButton>
        </Tooltip>
      </div>
      <div className={styles.commitActions}>
        <Button
          variant="primary"
          size="sm"
          disabled={!canCommit}
          onClick={() => commands.execute('changes.commit')}
        >
          {t('changes.commit.button', { count })}
        </Button>
        <Tooltip content={t('changes.commit.agentHint')}>
          <Button
            size="sm"
            disabled={!session}
            onClick={() => commands.execute('changes.commitWithAgent')}
          >
            {t('changes.commit.agent')}
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}

/**
 * The working copy as git sees it, staged and not; a click opens the review of a file in a
 * tab (0.2.5, D-113). No filter by session: staging and commits work on the whole index (D-143).
 */
export function ChangesWindow() {
  const { t } = useTranslation();
  const files = useChanges((state) => state.files);
  const activeTab = useLayout((state) => state.activeTabId);
  const error = useChanges((state) => state.error);
  const sessionId = useLayout((state) => state.lastSessionTabId);
  const shown = files ?? [];
  const added = shown.reduce((sum, file) => sum + file.added, 0);
  const removed = shown.reduce((sum, file) => sum + file.removed, 0);
  // A partly staged file is in both lists, as in git itself.
  const staged = shown.filter((file) => file.staged);
  const pending = shown.filter((file) => file.pending);

  return (
    <div className={styles.window}>
      <div className={styles.header}>
        <SectionLabel>{t('toolWindow.changes')}</SectionLabel>
        <Counts added={added} removed={removed} />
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
        {files === null && (
          <div className={styles.noGit}>
            <p className={styles.note}>{t('changes.noGit')}</p>
            <Button size="sm" onClick={() => commands.execute('toolWindow.show', { id: 'git' })}>
              {t('changes.setUpGit')}
            </Button>
          </div>
        )}
        {files && shown.length === 0 && <p className={styles.note}>{t('changes.none')}</p>}
        {staged.length > 0 && <Group side="staged" files={staged} activeTab={activeTab} />}
        {pending.length > 0 && <Group side="pending" files={pending} activeTab={activeTab} />}
      </div>
      {files && files.length > 0 && <CommitBox files={files} session={sessionId} />}
    </div>
  );
}
