import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DiffReply, DiffRequest } from '../diff/protocol';
import { languageOf } from './languages';
import styles from './OfficePreview.module.css';

type State = 'loading' | 'shown' | 'same' | 'binary' | 'tooLarge' | 'noGit' | 'broken';

/**
 * A file against its last commit in Monaco's diff editor, side by side or in one column
 * (0.2.5). Monaco draws in its own frame, see `src/diff/frame.ts`, and loads only here.
 */
export function DiffView({
  path,
  version,
  sideBySide,
}: {
  path: string;
  version: number;
  sideBySide: boolean;
}) {
  const { t } = useTranslation();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<State>('loading');
  const layout = useRef(sideBySide);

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
    window.fidget.getFileVersions(path).then(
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
  }, [ready, path, version]);

  useEffect(() => {
    layout.current = sideBySide;
    const request: DiffRequest = { type: 'layout', sideBySide };
    frameRef.current?.contentWindow?.postMessage(request, '*');
  }, [sideBySide]);

  return (
    <div className={styles.framed}>
      {state !== 'loading' && state !== 'shown' && (
        <p className={styles.notice}>{t(`files.diff.${state}`)}</p>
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
