import {
  Columns2,
  GitCommitHorizontal,
  GitCompare,
  History,
  Pencil,
  ShieldCheck,
  SlidersHorizontal,
  SquareTerminal,
} from 'lucide-react';
import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { commands, COMMIT_TAB_PREFIX, DECISIONS_TAB_PREFIX, FILE_TAB_PREFIX } from '../commands';
import { FileEditor } from '../editor/FileEditor';
import { CommitView } from '../git/CommitView';
import { HistoryView } from '../git/HistoryView';
import { DecisionsView } from '../inspector/DecisionsView';
import { SettingsView } from '../settings/SettingsView';
import { TerminalView } from '../terminal/TerminalView';
import { TERMINAL_TAB_PREFIX, useTerminals, type TerminalInfo } from '../store/terminals';
import { FileIcon } from '../files/FileIcon';
import { FileChangesView } from '../files/FileChangesView';
import { FileView } from '../files/FileView';
import { CHANGES_TAB_PREFIX, useChanges } from '../store/changes';
import { useTree, VIEW_TAB_PREFIX } from '../store/tree';
import { isDirty, useFiles } from '../store/files';
import { SessionView } from '../session/SessionView';
import { useLayout, type CenterTab } from '../store/layout';
import type { ExternalSession } from '../../../shared/ipc';
import { useSessions, type Session } from '../store/session';
import type { ChangedFile } from '../../../shared/files';
import { Button, Tabs, type TabItem } from '../ui';
import { ClaudeNotice } from './ClaudeNotice';
import styles from './CenterArea.module.css';

const UiKit = import.meta.env.DEV
  ? lazy(() => import('../dev/UiKit').then((module) => ({ default: module.UiKit })))
  : null;

function TabContent({ tab }: { tab: CenterTab | undefined }) {
  const { t } = useTranslation();
  if (tab?.kind === 'kit' && UiKit) {
    return (
      <Suspense>
        <UiKit />
      </Suspense>
    );
  }
  if (tab?.kind === 'view') {
    return <FileView key={tab.id} path={tab.id.slice(VIEW_TAB_PREFIX.length)} />;
  }
  if (tab?.kind === 'changes') {
    return <FileChangesView key={tab.id} path={tab.id.slice(CHANGES_TAB_PREFIX.length)} />;
  }
  if (tab?.kind === 'history') return <HistoryView />;
  if (tab?.kind === 'commit') {
    return <CommitView key={tab.id} hash={tab.id.slice(COMMIT_TAB_PREFIX.length)} />;
  }
  if (tab?.kind === 'settings') return <SettingsView />;
  if (tab?.kind === 'decisions') {
    return <DecisionsView key={tab.id} sessionId={tab.id.slice(DECISIONS_TAB_PREFIX.length)} />;
  }
  // Terminals are drawn apart from the active tab: they stay mounted while hidden.
  if (tab?.kind === 'terminal') return null;
  if (tab?.kind === 'file') {
    const path = tab.id.slice(FILE_TAB_PREFIX.length);
    return <FileEditor key={tab.id} path={path} />;
  }
  if (tab) return <SessionView key={tab.id} sessionId={tab.id} />;
  return (
    <div className={styles.empty}>
      <p>{t('session.noTabs')}</p>
      <Button variant="primary" onClick={() => commands.execute('session.new')}>
        {t('session.new')}
      </Button>
    </div>
  );
}

function fileTabItem(tab: CenterTab, dirty: boolean): TabItem {
  const path = tab.id.slice(FILE_TAB_PREFIX.length);
  const name = path.split(/[\\/]/).pop() ?? path;
  return {
    id: tab.id,
    label: dirty ? `${name} •` : name,
    icon: <Pencil size={12} aria-hidden />,
    title: path,
    closable: true,
    tone: 'memory',
  };
}

/** Permission decisions of a session; the tooltip says which one. */
function decisionsTabItem(tab: CenterTab, session: Session | undefined, label: string): TabItem {
  return {
    id: tab.id,
    label,
    icon: <ShieldCheck size={12} aria-hidden />,
    ...(session?.title ? { title: session.title } : {}),
    closable: true,
    tone: 'neutral',
  };
}

/** A shell; the tab names the program that runs in it now. */
function terminalTabItem(
  tab: CenterTab,
  terminals: Record<string, TerminalInfo>,
  fallback: string,
): TabItem {
  const info = terminals[tab.id.slice(TERMINAL_TAB_PREFIX.length)];
  return {
    id: tab.id,
    label: info?.title || fallback,
    ariaLabel: `${fallback}: ${info?.title || fallback}`,
    icon: <SquareTerminal size={12} aria-hidden />,
    closable: true,
    tone: 'neutral',
  };
}

function countsOf(files: ChangedFile[] | null | undefined, path: string) {
  const file = files?.find((item) => item.path === path);
  return file && !file.binary ? { added: file.added, removed: file.removed } : undefined;
}

/** A file view; in its diff mode the tab says so with the diff icon and the counts. */
function viewTabItem(
  tab: CenterTab,
  preview: boolean,
  diff: boolean,
  files: ChangedFile[] | null | undefined,
): TabItem {
  const path = tab.id.slice(VIEW_TAB_PREFIX.length);
  const name = path.split('/').pop() ?? path;
  const counts = diff ? countsOf(files, path) : undefined;
  return {
    id: tab.id,
    label: name,
    icon: diff ? <Columns2 size={12} aria-hidden /> : <FileIcon name={name} kind="file" />,
    title: path,
    closable: true,
    preview,
    tone: 'neutral',
    ...(counts ? { counts } : {}),
  };
}

function changesTabItem(
  tab: CenterTab,
  preview: boolean,
  files: ChangedFile[] | null | undefined,
  label: (name: string) => string,
): TabItem {
  const path = tab.id.slice(CHANGES_TAB_PREFIX.length);
  const name = path.split('/').pop() ?? path;
  const counts = countsOf(files, path);
  return {
    id: tab.id,
    label: name,
    ariaLabel: label(name),
    icon: <GitCompare size={12} aria-hidden />,
    title: path,
    closable: true,
    preview,
    tone: 'neutral',
    ...(counts ? { counts } : {}),
  };
}

function tabItem(
  tab: CenterTab,
  session: Session | undefined,
  external: ExternalSession | undefined,
  fallback: string,
) {
  // A turn running in a terminal shows on the tab the same way as one running here.
  const status = external ? (external.busy ? 'running' : 'idle') : session?.status;
  return {
    id: tab.id,
    label: session?.title ?? fallback,
    ...(session?.title ? { title: session.title } : {}),
    closable: true,
    ...(status && status !== 'idle' ? { status } : {}),
  };
}

export function CenterArea() {
  const { t } = useTranslation();
  const tabs = useLayout((state) => state.tabs);
  const activeTabId = useLayout((state) => state.activeTabId);
  const sessions = useSessions((state) => state.sessions);
  const external = useSessions((state) => state.external);
  const drafts = useFiles((state) => state.drafts);
  const previewTabId = useLayout((state) => state.previewTabId);
  const changedFiles = useChanges((state) => state.files);
  const diffShown = useTree((state) => state.diffShown);
  const terminals = useTerminals((state) => state.terminals);
  const terminalError = useTerminals((state) => state.error);
  const active = tabs.find((tab) => tab.id === activeTabId);

  return (
    <main className={styles.center}>
      {tabs.length > 0 && (
        <div className={styles.tabBar}>
          <Tabs
            label={t('shell.openTabs')}
            activeId={activeTabId}
            items={tabs.map((tab) =>
              tab.kind === 'view'
                ? viewTabItem(
                    tab,
                    tab.id === previewTabId,
                    diffShown[tab.id.slice(VIEW_TAB_PREFIX.length)] === true,
                    changedFiles,
                  )
                : tab.kind === 'changes'
                  ? changesTabItem(tab, tab.id === previewTabId, changedFiles, (name) =>
                      t('changes.tab', { name }),
                    )
                  : tab.kind === 'file'
                    ? fileTabItem(tab, isDirty(drafts[tab.id.slice(FILE_TAB_PREFIX.length)]))
                    : tab.kind === 'terminal'
                      ? terminalTabItem(tab, terminals, t('terminal.title'))
                      : tab.kind === 'history'
                        ? {
                            id: tab.id,
                            label: t('git.history.tab'),
                            icon: <History size={12} aria-hidden />,
                            closable: true,
                            tone: 'neutral',
                          }
                        : tab.kind === 'commit'
                          ? {
                              id: tab.id,
                              label: tab.id.slice(
                                COMMIT_TAB_PREFIX.length,
                                COMMIT_TAB_PREFIX.length + 7,
                              ),
                              ariaLabel: t('commit.tab', {
                                hash: tab.id.slice(COMMIT_TAB_PREFIX.length),
                              }),
                              icon: <GitCommitHorizontal size={12} aria-hidden />,
                              closable: true,
                              preview: tab.id === previewTabId,
                              tone: 'neutral',
                            }
                          : tab.kind === 'settings'
                            ? {
                                id: tab.id,
                                label: t('settings.title'),
                                icon: <SlidersHorizontal size={12} aria-hidden />,
                                closable: true,
                                tone: 'neutral',
                              }
                            : tab.kind === 'decisions'
                              ? decisionsTabItem(
                                  tab,
                                  sessions[tab.id.slice(DECISIONS_TAB_PREFIX.length)],
                                  t('decisions.tab'),
                                )
                              : tabItem(
                                  tab,
                                  sessions[tab.id],
                                  external[tab.id],
                                  t(`shell.tab.${tab.kind === 'kit' ? 'kit' : 'session'}`),
                                ),
            )}
            onSelect={(id) => commands.execute('tab.activate', { id })}
            onClose={(id) => commands.execute('tab.close', { id })}
            onPin={(id) => commands.execute('tab.pin', { id })}
          />
        </div>
      )}
      <ClaudeNotice />
      {terminalError && (
        <p className={styles.error} role="alert">
          {terminalError}
          <button
            type="button"
            className={styles.dismiss}
            onClick={() => useTerminals.getState().clearError()}
          >
            {t('common.close')}
          </button>
        </p>
      )}
      <div className={styles.content}>
        <TabContent tab={active} />
        {tabs
          .filter((tab) => tab.kind === 'terminal')
          .map((tab) => (
            <TerminalView
              key={tab.id}
              id={tab.id.slice(TERMINAL_TAB_PREFIX.length)}
              active={tab.id === activeTabId}
            />
          ))}
      </div>
    </main>
  );
}
