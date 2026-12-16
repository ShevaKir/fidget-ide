import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { FileVersions } from '../../../shared/files';
import type { DiffReply, DiffRequest } from '../diff/protocol';
import { languageOf } from './languages';
import styles from './OfficePreview.module.css';

type State = 'loading' | 'shown' | 'same' | 'binary' | 'tooLarge' | 'noGit' | 'broken';

/**
 * A file against its last commit in Monaco's diff editor, side by side or in one column
 * (0.2.5). Monaco draws in its own frame, see `src/diff/frame.ts`, and loads only here.
 * `load` gives other versions, such as a file before and after a commit (0.3.9).
 */
export function DiffView({
  path,
  version,
  sideBySide,
  load,
  same,
  findRequest = 0,
}: {
  path: string;
  version: number;
  sideBySide: boolean;
  load?: () => Promise<FileVersions | null>;
  /** Says what "no difference" means for these versions. */
  same?: string;
  /** Grows with every find request: Monaco opens its own find widget. */
  findRequest?: number;
}) {
  const { t } = useTranslation();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<State>('loading');
  const layout = useRef(sideBySide);
  // Kept from the first render: a view of other versions is keyed by what it shows.
  const [loader] = useState(() => load ?? (() => window.fidget.getFileVersions(path)));

  useEffect(() => {
    function handle(event: MessageEvent<DiffReply>) {
      if (event.source !== frameRef.current?.contentWindow) return;
      const message = event.data;
      if (message.type === 'ready') setReady(true);
      else if (message.type === 'shown') setState(message.changes > 0 ? 'shown' : 'same');
    }
    window.addEventListener('message', handle);
    return () => window.removeEventListener('message', handle);
  }, []);

  useEffect(() => {
    if (!ready) return;
    let stale = false;
    loader().then(
      (versions) => {
        if (stale) return;
        if (versions === null) setState('noGit');
        else if (versions.kind !== 'text') setState(versions.kind);
        else {
          const request: DiffRequest = {
            type: 'show',
            original: versions.head,
            modified: versions.current,
            language: languageOf(path) ?? null,
            sideBySide: layout.current,
          };
          frameRef.current?.contentWindow?.postMessage(request, '*');
        }
      },
      () => {
        if (!stale) setState('broken');
      },
    );
    return () => {
      stale = true;
    };
  }, [ready, path, version, loader]);

  useEffect(() => {
    layout.current = sideBySide;
    const request: DiffRequest = { type: 'layout', sideBySide };
    frameRef.current?.contentWindow?.postMessage(request, '*');
  }, [sideBySide]);

  useEffect(() => {
    if (findRequest === 0) return;
    // Focus has to be in the frame before Monaco can take it.
    frameRef.current?.focus();
    const request: DiffRequest = { type: 'find' };
    frameRef.current?.contentWindow?.postMessage(request, '*');
  }, [findRequest]);

  return (
    <div className={styles.framed}>
      {state !== 'loading' && state !== 'shown' && (
        <p className={styles.notice}>
          {state === 'same' && same ? same : t(`files.diff.${state}`)}
        </p>
      )}
      <iframe
        ref={frameRef}
        className={styles.frame}
        data-hidden={state !== 'shown'}
        src="diff.html"
        title={t('files.diff.title', { name: path.split('/').pop() ?? path })}
      />
    </div>
  );
}
