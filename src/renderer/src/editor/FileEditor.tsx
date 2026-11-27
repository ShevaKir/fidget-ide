import { FolderOpen } from 'lucide-react';
import { useEffect, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { AgentFileKind } from '../../../shared/ipc';
import { commands } from '../commands';
import { isDirty, useFiles } from '../store/files';
import { Button, TabToolbar } from '../ui';
import { DeleteMemoryDialog } from './DeleteMemoryDialog';
import styles from './FileEditor.module.css';

/** The file manager has a different name on each system. */
const revealKey = navigator.userAgent.includes('Mac')
  ? 'editor.revealMac'
  : navigator.userAgent.includes('Windows')
    ? 'editor.revealWindows'
    : 'editor.revealOther';

/** The folder may be cut from the start; the file name always stays visible. */
function SplitPath({ path }: { path: string }) {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1;
  return (
    <span className={styles.path} title={path}>
      <span className={styles.folder} dir="rtl">
        <bdi dir="ltr">{path.slice(0, cut)}</bdi>
      </span>
      <span className={styles.fileName}>{path.slice(cut)}</span>
    </span>
  );
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Plain text editing for CLAUDE.md and memory entries; no code editor needed (D-083). */
export function FileEditor({ path }: { path: string }) {
  const { t } = useTranslation();
  const draft = useFiles((state) => state.drafts[path]);
  const { load, edit, markSaved, forget } = useFiles.getState();
  const [kind, setKind] = useState<AgentFileKind | null>(null);
  const [displayPath, setDisplayPath] = useState(path);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const name = path.split(/[\\/]/).pop() ?? path;
  const dirty = isDirty(draft);

  useEffect(() => {
    let cancelled = false;
    window.fidget
      .readAgentFile(path)
      .then((file) => {
        if (cancelled) return;
        setKind(file.kind);
        setDisplayPath(file.displayPath);
        // A draft from an earlier visit wins over the disk.
        if (!useFiles.getState().drafts[path]) load(path, file.text);
      })
      .catch((failure: unknown) => {
        if (!cancelled) setError(errorText(failure));
      });
    return () => {
      cancelled = true;
    };
  }, [path, load]);

  async function save() {
    if (!draft || !dirty || saving) return;
    setSaving(true);
    setError(null);
    try {
      await commands.executeAsync('file.save', { path, text: draft.text });
      markSaved(path, draft.text);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    setConfirming(false);
    setError(null);
    try {
      await commands.executeAsync('memory.delete', { path });
      forget(path);
    } catch (failure) {
      setError(errorText(failure));
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      void save();
    }
  }

  return (
    <div className={styles.editor}>
      <TabToolbar label={name}>
        {dirty && <span className={styles.unsaved}>{t('editor.unsaved')}</span>}
        {kind === 'memory' && (
          <Button variant="danger" size="sm" onClick={() => setConfirming(true)}>
            {t('editor.deleteMemory')}
          </Button>
        )}
        <Button variant="primary" size="sm" disabled={!dirty || saving} onClick={() => void save()}>
          {t('editor.save')}
        </Button>
      </TabToolbar>
      {error && <p className={styles.error}>{error}</p>}
      {draft && (
        <textarea
          className={styles.text}
          aria-label={t('editor.label', { name })}
          value={draft.text}
          spellCheck={false}
          onChange={(event) => edit(path, event.target.value)}
          onKeyDown={onKeyDown}
        />
      )}
      <footer className={styles.footer}>
        <SplitPath path={displayPath} />
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void commands.executeAsync('file.reveal', { path })}
        >
          <FolderOpen size={14} aria-hidden />
          {t(revealKey)}
        </Button>
      </footer>
      <DeleteMemoryDialog
        name={confirming ? name : null}
        onConfirm={() => void remove()}
        onCancel={() => setConfirming(false)}
      />
    </div>
  );
}
