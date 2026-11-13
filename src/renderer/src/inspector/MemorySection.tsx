import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { InstructionFile, MemoryEntry } from '../../../shared/agent/events';
import { commands } from '../commands';
import { DeleteMemoryDialog } from '../editor/DeleteMemoryDialog';
import { Button, Input, SectionLabel } from '../ui';
import { formatTokens } from './format';
import styles from './MemorySection.module.css';

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const openFile = (path: string) => commands.execute('file.open', { path });

function SavedCard({ sessionId, entry }: { sessionId: string; entry: MemoryEntry }) {
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  async function remove() {
    setConfirming(false);
    setError(null);
    try {
      await commands.executeAsync('memory.delete', { path: entry.path });
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  return (
    <div className={styles.card} role="group" aria-label={t('inspector.memorySaved')}>
      <span className={styles.cardLabel}>{t('inspector.memorySaved')}</span>
      <p className={styles.cardText}>{entry.description || entry.body}</p>
      <div className={styles.cardActions}>
        <Button
          variant="memory"
          size="sm"
          onClick={() => commands.execute('memory.keep', { id: sessionId })}
        >
          {t('inspector.memoryKeep')}
        </Button>
        <Button
          variant="memory"
          size="sm"
          onClick={() => {
            commands.execute('memory.keep', { id: sessionId });
            openFile(entry.path);
          }}
        >
          {t('inspector.memoryEdit')}
        </Button>
        <Button variant="memory" size="sm" onClick={() => setConfirming(true)}>
          {t('inspector.memoryDelete')}
        </Button>
      </div>
      {error && <p className={styles.error}>{error}</p>}
      <DeleteMemoryDialog
        name={confirming ? entry.title : null}
        onConfirm={() => void remove()}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}

export function InstructionList({ files }: { files: InstructionFile[] }) {
  const { t, i18n } = useTranslation();
  if (files.length === 0) return <p className={styles.empty}>{t('inspector.noInstructions')}</p>;
  return (
    <ul className={styles.list} aria-label={t('inspector.instructionFiles')}>
      {files.map((file) => (
        <li key={file.path}>
          <button
            type="button"
            className={styles.row}
            title={t('inspector.openFile', { path: file.path })}
            onClick={() => openFile(file.path)}
          >
            <span className={styles.name}>{file.name}</span>
            <span className={styles.muted}>{t(`inspector.scope.${file.scope}`)}</span>
            <span className={styles.grow} />
            <span className={styles.muted}>
              {t('inspector.tokenCount', { tokens: formatTokens(file.tokens, i18n.language) })}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function MemoryList({ entries }: { entries: MemoryEntry[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const label = t('inspector.memoryCount', { count: entries.length });

  if (entries.length === 0) return <p className={styles.empty}>{label}</p>;
  const Chevron = open ? ChevronDown : ChevronRight;
  return (
    <>
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Chevron size={12} aria-hidden />
        {label}
      </button>
      {open && (
        <ul className={styles.entries} aria-label={t('inspector.memoryEntries')}>
          {entries.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                className={styles.entry}
                title={t('inspector.openFile', { path: entry.path })}
                onClick={() => openFile(entry.path)}
              >
                <span className={styles.name}>{entry.title}</span>
                {entry.description && <span className={styles.muted}>{entry.description}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function RememberField({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const value = text.trim();
    if (!value || busy) return;
    setBusy(true);
    setError(null);
    try {
      await commands.executeAsync('memory.remember', { id: sessionId, text: value });
      setText('');
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className={styles.remember} onSubmit={(event) => void submit(event)}>
      <Input
        aria-label={t('inspector.rememberLabel')}
        placeholder={t('inspector.rememberLabel')}
        value={text}
        disabled={busy}
        onChange={(event) => setText(event.target.value)}
      />
      {error && <p className={styles.error}>{error}</p>}
    </form>
  );
}

interface MemorySectionProps {
  sessionId: string;
  instructions: InstructionFile[] | null;
  memory: MemoryEntry[] | null;
  savedMemory: MemoryEntry | null;
  showInstructions: boolean;
  showMemory: boolean;
  /** The window spaces its sections. */
  className: string | undefined;
}

export function MemorySection({
  sessionId,
  instructions,
  memory,
  savedMemory,
  showInstructions,
  showMemory,
  className,
}: MemorySectionProps) {
  const { t } = useTranslation();
  const known = (showInstructions && instructions) || (showMemory && memory);

  return (
    <section aria-label={t('inspector.memory')} className={className}>
      <SectionLabel>{t('inspector.memory')}</SectionLabel>
      {!known && <p className={styles.empty}>{t('inspector.contextEmpty')}</p>}
      {showInstructions && instructions && <InstructionList files={instructions} />}
      {showMemory && savedMemory && <SavedCard sessionId={sessionId} entry={savedMemory} />}
      {showMemory && memory && (
        <>
          <MemoryList entries={memory} />
          <RememberField sessionId={sessionId} />
        </>
      )}
    </section>
  );
}
