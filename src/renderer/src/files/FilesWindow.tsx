import { useVirtualizer } from '@tanstack/react-virtual';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  FilePlus,
  FolderPlus,
  RefreshCw,
  TriangleAlert,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { GitFileStatus, TreeEntry } from '../../../shared/files';
import { commands, fileMention } from '../commands';
import { useLayout } from '../store/layout';
import { useTree } from '../store/tree';
import {
  Button,
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
  Dialog,
  IconButton,
  Input,
  SectionLabel,
  StatusDot,
  Tooltip,
} from '../ui';
import { FileIcon } from './FileIcon';
import styles from './FilesWindow.module.css';
import { indexStatus, statusLetter, statusOf } from './status';
import { MENTION_TYPE } from './mentionDrag';
import { useSessionMarks, useTouches } from './useTouches';

const ROW_PX = 24;
/** A level is as wide as the arrow and its gap: files sit under their folder's name. */
const LEVEL_PX = 18;
const indent = (depth: number) => depth * LEVEL_PX + 4;
const MAX_RESULTS = 200;

type Row =
  | { kind: 'entry'; entry: TreeEntry; depth: number; ignored: boolean }
  | { kind: 'edit'; depth: number; initial: string; path: string | null };

/** Visible rows in order; the name field takes the place of the row being named. */
function flatten(
  children: Record<string, TreeEntry[]>,
  expanded: Record<string, true>,
  editing: ReturnType<typeof useTree.getState>['editing'],
): Row[] {
  const rows: Row[] = [];
  const walk = (folder: string, depth: number, ignored: boolean) => {
    if (editing?.kind === 'create' && editing.folder === folder) {
      rows.push({ kind: 'edit', depth, initial: '', path: null });
    }
    for (const entry of children[folder] ?? []) {
      const dimmed = ignored || entry.ignored;
      if (editing?.kind === 'rename' && editing.path === entry.path) {
        rows.push({ kind: 'edit', depth, initial: entry.name, path: entry.path });
      } else {
        rows.push({ kind: 'entry', entry, depth, ignored: dimmed });
      }
      if (entry.kind === 'folder' && expanded[entry.path]) walk(entry.path, depth + 1, dimmed);
    }
  };
  walk('', 0, false);
  return rows;
}

function folderOf(entry: TreeEntry): string {
  if (entry.kind === 'folder') return entry.path;
  const index = entry.path.lastIndexOf('/');
  return index === -1 ? '' : entry.path.slice(0, index);
}

interface NameFieldProps {
  initial: string;
  depth: number;
  /** Sessions that wrote the file being renamed: they will not know its new name. */
  writers: string[];
}

function NameField({ initial, depth, writers }: NameFieldProps) {
  const { t } = useTranslation();
  const commit = useTree((state) => state.commitEditing);
  const cancel = useTree((state) => state.setEditing);
  const [name, setName] = useState(initial);
  const done = useRef(false);

  function finish(value: string | null) {
    if (done.current) return;
    done.current = true;
    if (value === null) cancel(null);
    else void commit(value);
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') finish(name);
    if (event.key === 'Escape') finish(null);
  }

  return (
    <div className={styles.edit} style={{ paddingLeft: indent(depth) }}>
      <Input
        autoFocus
        aria-label={t('files.nameLabel')}
        value={name}
        onChange={(event) => setName(event.target.value)}
        onFocus={(event) => {
          // Select the name without its extension, as Finder and VS Code do.
          const dot = initial.lastIndexOf('.');
          event.target.setSelectionRange(0, dot > 0 ? dot : initial.length);
        }}
        onKeyDown={handleKey}
        onBlur={() => finish(name === initial ? null : name)}
      />
      {writers.length > 0 && (
        <Tooltip content={t('files.renameTouched', { sessions: writers.join(', ') })}>
          <span
            className={styles.overlap}
            role="img"
            aria-label={t('files.renameTouched', { sessions: writers.join(', ') })}
          >
            <TriangleAlert size={12} aria-hidden />
          </span>
        </Tooltip>
      )}
    </div>
  );
}

interface EntryRowProps {
  entry: TreeEntry;
  depth: number;
  ignored: boolean;
  status: GitFileStatus | undefined;
  /** Sessions of this window that wrote the file. */
  sessions: string[];
  overlap: boolean;
}

function EntryRow({ entry, depth, ignored, status, sessions, overlap }: EntryRowProps) {
  const { t } = useTranslation();
  const expanded = useTree((state) => Boolean(state.expanded[entry.path]));
  const selected = useTree((state) => state.selected === entry.path);
  const copied = useTree((state) => state.copied);
  const marks = useSessionMarks();
  const isFolder = entry.kind === 'folder';
  const run = (id: string, params?: unknown) => () => commands.execute(id, params);
  const path = { path: entry.path };

  function open(event: MouseEvent<HTMLButtonElement>) {
    useTree.getState().select(entry.path);
    if (!isFolder) {
      commands.execute('projectFile.view', path);
    } else if (event.altKey) {
      // Alt+click opens or closes everything inside, as in VS Code.
      const id = expanded ? 'projectFile.collapseAll' : 'projectFile.expandAll';
      commands.execute(id, { folder: entry.path });
    } else {
      useTree.getState().toggle(entry.path);
    }
  }

  function handleKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === 'F2') commands.execute('projectFile.rename', path);
    if (event.key === 'Delete' || (event.key === 'Backspace' && event.metaKey)) {
      commands.execute('projectFile.delete', { path: entry.path, kind: entry.kind });
    }
  }

  function handleDragStart(event: DragEvent<HTMLButtonElement>) {
    event.dataTransfer.setData(MENTION_TYPE, fileMention(entry.path));
    event.dataTransfer.setData('text/plain', fileMention(entry.path));
    event.dataTransfer.effectAllowed = 'copy';
  }

  const names = sessions.map((id) => marks[id]?.title ?? t('session.new'));
  const writer = sessions[0] ? marks[sessions[0]] : undefined;
  const overlapText = t('files.overlap', { sessions: names.join(', ') });
  const writerText = t('files.touchedBy', { session: names[0] ?? '' });
  const mark = overlap ? (
    <Tooltip content={overlapText}>
      <span className={styles.overlap} role="img" aria-label={overlapText}>
        <TriangleAlert size={12} aria-hidden />
      </span>
    </Tooltip>
  ) : writer ? (
    <Tooltip content={writerText}>
      <span className={styles.session}>
        <StatusDot status={writer.status} label={writerText} />
      </span>
    </Tooltip>
  ) : null;

  return (
    <ContextMenu
      trigger={
        <button
          type="button"
          className={styles.row}
          style={{ paddingLeft: indent(depth) }}
          data-selected={selected}
          data-ignored={ignored}
          data-git={status}
          aria-expanded={isFolder ? expanded : undefined}
          draggable
          onClick={open}
          onDoubleClick={isFolder ? undefined : run('projectFile.keepOpen', path)}
          onKeyDown={handleKey}
          onDragStart={handleDragStart}
          onContextMenu={() => useTree.getState().select(entry.path)}
        >
          {isFolder && (
            <span className={styles.chevron}>
              {expanded ? (
                <ChevronDown size={12} aria-hidden />
              ) : (
                <ChevronRight size={12} aria-hidden />
              )}
            </span>
          )}
          <FileIcon name={entry.name} kind={entry.kind} open={expanded} />
          <span className={styles.name}>{entry.name}</span>
          {mark}
          {status && !isFolder && (
            <Tooltip content={t(`files.git.${status}`)}>
              <span className={styles.letter} role="img" aria-label={t(`files.git.${status}`)}>
                {statusLetter[status]}
              </span>
            </Tooltip>
          )}
        </button>
      }
    >
      {!isFolder && (
        <>
          <ContextMenuItem onSelect={run('projectFile.keepOpen', path)}>
            {t('files.open')}
          </ContextMenuItem>
          <ContextMenuItem onSelect={run('projectFile.openWithSystem', path)}>
            {t('files.openWithSystem')}
          </ContextMenuItem>
        </>
      )}
      {isFolder && (
        <>
          <ContextMenuItem onSelect={run('projectFile.expandAll', { folder: entry.path })}>
            {t('files.expandAll')}
          </ContextMenuItem>
          <ContextMenuItem onSelect={run('projectFile.collapseAll', { folder: entry.path })}>
            {t('files.collapseInside')}
          </ContextMenuItem>
          <ContextMenuSeparator />
        </>
      )}
      <ContextMenuItem onSelect={run('projectFile.reveal', path)}>
        {t('files.reveal')}
      </ContextMenuItem>
      <ContextMenuItem onSelect={run('projectFile.mention', path)}>
        {t('files.mention')}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={run('projectFile.copyPath', { ...path, absolute: false })}>
        {t('files.copyRelativePath')}
      </ContextMenuItem>
      <ContextMenuItem onSelect={run('projectFile.copyPath', { ...path, absolute: true })}>
        {t('files.copyPath')}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        onSelect={run('projectFile.create', { folder: folderOf(entry), kind: 'file' })}
      >
        {t('files.newFile')}
      </ContextMenuItem>
      <ContextMenuItem
        onSelect={run('projectFile.create', { folder: folderOf(entry), kind: 'folder' })}
      >
        {t('files.newFolder')}
      </ContextMenuItem>
      <ContextMenuItem onSelect={run('projectFile.copy', path)}>{t('files.copy')}</ContextMenuItem>
      <ContextMenuItem
        disabled={!copied}
        onSelect={run('projectFile.paste', { folder: folderOf(entry) })}
      >
        {t('files.paste')}
      </ContextMenuItem>
      <ContextMenuItem onSelect={run('projectFile.rename', path)}>
        {t('files.rename')}
      </ContextMenuItem>
      <ContextMenuItem onSelect={run('projectFile.delete', { path: entry.path, kind: entry.kind })}>
        {t('files.delete')}
      </ContextMenuItem>
    </ContextMenu>
  );
}

function SearchResults({ query }: { query: string }) {
  const { t } = useTranslation();
  const [files, setFiles] = useState<string[] | null>(null);

  useEffect(() => {
    void window.fidget.listProjectFiles().then(setFiles);
  }, []);

  const results = useMemo(() => {
    const needle = query.toLowerCase();
    const matches = (files ?? []).filter((file) => file.toLowerCase().includes(needle));
    const byName = (file: string) => (file.split('/').pop() ?? file).toLowerCase().includes(needle);
    return [...matches.filter(byName), ...matches.filter((file) => !byName(file))].slice(
      0,
      MAX_RESULTS,
    );
  }, [files, query]);

  if (files === null) return null;
  if (results.length === 0) return <p className={styles.empty}>{t('files.noResults')}</p>;
  return (
    <div className={styles.results} role="list" aria-label={t('files.results')}>
      {results.map((file) => {
        const slash = file.lastIndexOf('/');
        return (
          <button
            key={file}
            type="button"
            role="listitem"
            className={styles.result}
            draggable
            onClick={() => commands.execute('projectFile.view', { path: file })}
            onDoubleClick={() => commands.execute('projectFile.keepOpen', { path: file })}
            onDragStart={(event) => {
              event.dataTransfer.setData(MENTION_TYPE, fileMention(file));
              event.dataTransfer.setData('text/plain', fileMention(file));
            }}
          >
            <FileIcon name={file.slice(slash + 1)} kind="file" />
            <span className={styles.name}>{file.slice(slash + 1)}</span>
            {slash > 0 && <span className={styles.folder}>{file.slice(0, slash)}</span>}
          </button>
        );
      })}
    </div>
  );
}

function DeleteDialog() {
  const { t } = useTranslation();
  const pending = useTree((state) => state.pendingDelete);
  const confirm = useTree((state) => state.confirmDelete);
  const cancel = useTree((state) => state.askDelete);
  const touches = useTouches();
  const marks = useSessionMarks();

  // A running session may write the file again or fail on it.
  const inside = (file: string) =>
    pending !== null && (file === pending.path || file.startsWith(`${pending.path}/`));
  const writers = [...touches.files].filter(([file]) => inside(file)).flatMap(([, ids]) => ids);
  const names = [...new Set(writers)].map((id) => marks[id]?.title ?? t('session.new'));

  return (
    <Dialog
      open={pending !== null}
      title={t('files.deleteTitle', { name: pending?.name ?? '' })}
      description={t(pending?.kind === 'folder' ? 'files.deleteFolderBody' : 'files.deleteBody')}
      onOpenChange={(open) => {
        if (!open) cancel(null);
      }}
    >
      {names.length > 0 && (
        <p className={styles.warning}>{t('files.deleteTouched', { sessions: names.join(', ') })}</p>
      )}
      <div className={styles.dialogActions}>
        <Button variant="danger" onClick={() => void confirm()}>
          {t('files.deleteConfirm')}
        </Button>
        <Button variant="ghost" onClick={() => cancel(null)}>
          {t('common.cancel')}
        </Button>
      </div>
    </Dialog>
  );
}

export function FilesWindow() {
  const { t } = useTranslation();
  const children = useTree((state) => state.children);
  const expanded = useTree((state) => state.expanded);
  const editing = useTree((state) => state.editing);
  const git = useTree((state) => state.git);
  const error = useTree((state) => state.error);
  const clearError = useTree((state) => state.clearError);
  const activeTabId = useLayout((state) => state.activeTabId);
  const touches = useTouches();
  const marks = useSessionMarks();
  const [query, setQuery] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => flatten(children, expanded, editing), [children, expanded, editing]);
  const status = useMemo(() => indexStatus(git), [git]);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_PX,
    overscan: 12,
  });

  // The tree follows the file shown in the center, as in an IDE.
  useEffect(() => {
    const tab = useLayout.getState().tabs.find((item) => item.id === activeTabId);
    if (tab?.kind !== 'view') return;
    const path = tab.id.slice(tab.id.indexOf(':') + 1);
    void useTree.getState().reveal(path);
  }, [activeTabId]);

  return (
    <div className={styles.window}>
      <div className={styles.header}>
        <SectionLabel>{t('toolWindow.files')}</SectionLabel>
        <div className={styles.headerActions}>
          <IconButton
            aria-label={t('files.newFile')}
            onClick={() => commands.execute('projectFile.create', { folder: '', kind: 'file' })}
          >
            <FilePlus size={14} aria-hidden />
          </IconButton>
          <IconButton
            aria-label={t('files.newFolder')}
            onClick={() => commands.execute('projectFile.create', { folder: '', kind: 'folder' })}
          >
            <FolderPlus size={14} aria-hidden />
          </IconButton>
          <IconButton
            aria-label={t('files.refresh')}
            onClick={() => commands.execute('projectFile.refresh')}
          >
            <RefreshCw size={14} aria-hidden />
          </IconButton>
          <IconButton
            aria-label={t('files.collapseAll')}
            onClick={() => commands.execute('projectFile.collapseAll', { folder: '' })}
          >
            <ChevronsDownUp size={14} aria-hidden />
          </IconButton>
        </div>
      </div>
      <Input
        className={styles.search}
        type="search"
        aria-label={t('files.search')}
        placeholder={t('files.search')}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') setQuery('');
        }}
      />
      {error && (
        <p className={styles.error} role="alert">
          {t('files.failed', { message: error })}
          <button type="button" className={styles.dismiss} onClick={clearError}>
            {t('common.close')}
          </button>
        </p>
      )}
      {query.trim() ? (
        <SearchResults query={query.trim()} />
      ) : (
        <div
          ref={scrollRef}
          className={styles.scroll}
          role="tree"
          aria-label={t('toolWindow.files')}
          onContextMenu={(event) => {
            if (event.target === event.currentTarget) event.preventDefault();
          }}
        >
          <div className={styles.rows} style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((item) => {
              const row = rows[item.index];
              if (!row) return null;
              return (
                <div
                  key={row.kind === 'entry' ? row.entry.path : `edit:${item.index}`}
                  role="treeitem"
                  aria-level={row.depth + 1}
                  aria-selected={false}
                  className={styles.slot}
                  style={{ transform: `translateY(${item.start}px)` }}
                >
                  {row.kind === 'edit' ? (
                    <NameField
                      initial={row.initial}
                      depth={row.depth}
                      writers={(row.path ? (touches.files.get(row.path) ?? []) : []).map(
                        (id) => marks[id]?.title ?? t('session.new'),
                      )}
                    />
                  ) : (
                    <EntryRow
                      entry={row.entry}
                      depth={row.depth}
                      ignored={row.ignored}
                      status={statusOf(status, row.entry.path, row.entry.kind)}
                      sessions={touches.files.get(row.entry.path) ?? []}
                      overlap={
                        row.entry.kind === 'folder'
                          ? touches.overlapFolders.has(row.entry.path)
                          : (touches.files.get(row.entry.path)?.length ?? 0) > 1
                      }
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <DeleteDialog />
    </div>
  );
}
