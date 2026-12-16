import { Pencil, Smartphone, Trash2, X } from 'lucide-react';
import { useEffect, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { ExternalSession, SessionSummary } from '../../../shared/ipc';
import { commands } from '../commands';
import { useLayout } from '../store/layout';
import { useSessions, type Session } from '../store/session';
import { Button, Dialog, IconButton, Input, SectionLabel, StatusDot } from '../ui';
import styles from './SessionsWindow.module.css';

function titleOf(session: Session, fallback: string): string {
  return session.title ?? fallback;
}

function statusLabel(session: Session): 'idle' | 'opened' | Session['status'] {
  if (session.status === 'idle' && session.items.length > 0) return 'opened';
  return session.status;
}

function terminalLabel(external: ExternalSession): string {
  return external.busy ? 'status.terminalBusy' : 'status.terminalIdle';
}

/** A running process in the terminal is shown like one here; an idle one gets no dot. */
function TerminalStatus({ external }: { external: ExternalSession }) {
  return external.busy ? <StatusDot status="running" /> : null;
}

function isBusy(session: Session): boolean {
  return session.turnActive || session.status === 'running' || session.status === 'waiting';
}

interface SessionRowProps {
  session: Session;
  onClose(session: Session): void;
}

function SessionRow({ session, onClose }: SessionRowProps) {
  const { t } = useTranslation();
  const activeTabId = useLayout((state) => state.activeTabId);
  const rename = useSessions((state) => state.rename);
  const external = useSessions((state) => state.external[session.id]);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const title = titleOf(session, t('session.new'));

  function commit() {
    setEditing(false);
    if (name.trim() && name.trim() !== title) void rename(session.id, name.trim());
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') commit();
    if (event.key === 'Escape') setEditing(false);
  }

  if (editing) {
    return (
      <Input
        autoFocus
        aria-label={t('session.nameLabel')}
        value={name}
        onChange={(event) => setName(event.target.value)}
        onKeyDown={handleKey}
        onBlur={commit}
      />
    );
  }

  return (
    <div className={styles.row} data-actions="2" data-active={session.id === activeTabId}>
      <button
        type="button"
        className={styles.item}
        onClick={() => commands.execute('session.focus', { id: session.id })}
      >
        <span className={styles.title}>
          {external ? (
            <TerminalStatus external={external} />
          ) : (
            session.status !== 'idle' && <StatusDot status={session.status} />
          )}
          <span className={styles.name}>{title}</span>
          {/* Can be driven from claude.ai or the phone (D-165). */}
          {session.remote.status === 'connected' && (
            <Smartphone
              size={12}
              className={styles.remote}
              role="img"
              aria-label={t('session.remote.label')}
            />
          )}
        </span>
        <span className={styles.subtitle} data-status={external ? undefined : session.status}>
          {t(external ? terminalLabel(external) : `status.${statusLabel(session)}`)}
        </span>
      </button>
      <div className={styles.actions}>
        <IconButton
          aria-label={t('session.rename')}
          onClick={() => {
            setName(title);
            setEditing(true);
          }}
        >
          <Pencil size={13} aria-hidden />
        </IconButton>
        <IconButton aria-label={t('session.close')} onClick={() => onClose(session)}>
          <X size={14} aria-hidden />
        </IconButton>
      </div>
    </div>
  );
}

interface HistoryRowProps {
  summary: SessionSummary;
  onDelete(summary: SessionSummary): void;
}

function HistoryRow({ summary, onDelete }: HistoryRowProps) {
  const { t, i18n } = useTranslation();
  const open = useSessions((state) => state.open);
  const external = useSessions((state) => state.external[summary.id]);
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
    summary.updatedAt,
  );

  return (
    <div className={styles.row} data-actions="1">
      <button
        type="button"
        className={styles.item}
        onClick={() =>
          void open(summary).then(() => commands.execute('session.focus', { id: summary.id }))
        }
      >
        <span className={styles.title}>
          {external && <TerminalStatus external={external} />}
          <span className={styles.name}>{summary.title}</span>
        </span>
        <span className={styles.subtitle}>
          {external ? `${t(terminalLabel(external))} · ` : ''}
          {date}
          {summary.costUsd !== undefined && ` · ~$${summary.costUsd.toFixed(2)}`}
        </span>
      </button>
      <div className={styles.actions}>
        <IconButton aria-label={t('session.delete')} onClick={() => onDelete(summary)}>
          <Trash2 size={13} aria-hidden />
        </IconButton>
      </div>
    </div>
  );
}

type PendingAction =
  { kind: 'close'; session: Session } | { kind: 'delete'; summary: SessionSummary };

export function SessionsWindow() {
  const { t } = useTranslation();
  const sessions = useSessions((state) => state.sessions);
  const history = useSessions((state) => state.history);
  const refreshHistory = useSessions((state) => state.refreshHistory);
  const deleteFromHistory = useSessions((state) => state.deleteFromHistory);
  const [pending, setPending] = useState<PendingAction | null>(null);

  useEffect(() => {
    void refreshHistory();
  }, [refreshHistory]);

  function closeSession(session: Session) {
    if (isBusy(session)) setPending({ kind: 'close', session });
    else commands.execute('session.close', { id: session.id });
  }

  function confirm() {
    if (pending?.kind === 'close') commands.execute('session.close', { id: pending.session.id });
    if (pending?.kind === 'delete') void deleteFromHistory(pending.summary.id);
    setPending(null);
  }

  const tabs = useLayout((state) => state.tabs);
  const opened = Object.values(sessions).filter(
    (session) => session.items.length > 0 || tabs.some((tab) => tab.id === session.id),
  );
  const past = history.filter((summary) => !sessions[summary.id]);

  return (
    <div className={styles.list}>
      <SectionLabel>{t('toolWindow.sessions')}</SectionLabel>
      {opened.length === 0 && past.length === 0 && (
        <div className={styles.emptyState}>
          <p className={styles.empty}>{t('session.noSessions')}</p>
          <p className={styles.empty}>{t('session.noSessionsHint')}</p>
          <Button size="sm" onClick={() => commands.execute('session.new')}>
            {t('session.new')}
          </Button>
        </div>
      )}
      {opened.map((session) => (
        <SessionRow key={session.id} session={session} onClose={closeSession} />
      ))}
      {past.length > 0 && (
        <>
          <div className={styles.historyLabel}>
            <SectionLabel>{t('session.historyCount', { count: past.length })}</SectionLabel>
          </div>
          {past.map((summary) => (
            <HistoryRow
              key={summary.id}
              summary={summary}
              onDelete={(item) => setPending({ kind: 'delete', summary: item })}
            />
          ))}
        </>
      )}
      <Dialog
        open={pending !== null}
        title={t(pending?.kind === 'delete' ? 'session.deleteTitle' : 'session.closeTitle')}
        description={
          pending?.kind === 'delete'
            ? t('session.deleteBody', { title: pending.summary.title })
            : t('session.closeBody')
        }
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
      >
        <div className={styles.dialogActions}>
          <Button variant="danger" onClick={confirm}>
            {t(pending?.kind === 'delete' ? 'session.deleteConfirm' : 'session.closeConfirm')}
          </Button>
          <Button variant="ghost" onClick={() => setPending(null)}>
            {t('common.cancel')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
