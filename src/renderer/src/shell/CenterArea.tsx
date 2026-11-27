import { Columns2, GitCompare, History, Pencil, Terminal } from 'lucide-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { commands, FILE_TAB_PREFIX } from '../commands';
import { FileEditor } from '../editor/FileEditor';
import { HistoryView } from '../git/HistoryView';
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
import styles from './CenterArea.module.css';

const COPIED_NOTICE_MS = 2000;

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

function ContinueInTerminal({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => void window.fidget.copyResumeCommand(sessionId).then(() => setCopied(true))}
    >
      <Terminal size={12} aria-hidden />
      {copied ? t('session.commandCopied') : t('session.continueInTerminal')}
    </Button>
  );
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
  const active = tabs.find((tab) => tab.id === activeTabId);
  // Resuming in a terminal next to the one already running would start a second process.
  const showContinue =
    active?.kind === 'session' &&
    (sessions[active.id]?.items.length ?? 0) > 0 &&
    !external[active.id];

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
                    : tab.kind === 'history'
                      ? {
                          id: tab.id,
                          label: t('git.history.tab'),
                          icon: <History size={12} aria-hidden />,
                          closable: true,
                          tone: 'neutral',
                        }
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
          {showContinue && <ContinueInTerminal sessionId={active.id} />}
        </div>
      )}
      <div className={styles.content}>
        <TabContent tab={active} />
      </div>
    </main>
  );
}
