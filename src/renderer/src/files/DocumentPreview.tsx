import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DocumentReply, DocumentRequest } from '../document/protocol';
import { Loading } from '../ui';
import styles from './OfficePreview.module.css';

type State = 'loading' | 'shown' | 'broken' | 'tooLarge';

/**
 * A Word document as Word lays it out: pages, fonts, colors, headers and footers
 * (0.3.3+). It draws in its own frame, see `src/document/frame.ts`.
 */
export function DocumentPreview({ path, version }: { path: string; version: number }) {
  const { t } = useTranslation();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const [state, setState] = useState<State>('loading');

  useEffect(() => {
    function handle(event: MessageEvent<DocumentReply>) {
      if (event.source !== frameRef.current?.contentWindow) return;
      const message = event.data;
      if (message.type === 'ready') setReady(true);
      else if (message.type === 'rendered') setState('shown');
      else if (message.type === 'failed') setState('broken');
      else if (message.type === 'link') window.fidget.openExternal(message.href);
    }
    window.addEventListener('message', handle);
    return () => window.removeEventListener('message', handle);
  }, []);

  useEffect(() => {
    if (!ready) return;
    let stale = false;
    window.fidget.readProjectBinary(path).then(
      (content) => {
        if (stale) return;
        if (content.kind === 'tooLarge') {
          setState('tooLarge');
          return;
        }
        const request: DocumentRequest = { type: 'render', data: content.data };
        frameRef.current?.contentWindow?.postMessage(request, '*');
      },
      () => {
        if (!stale) setState('broken');
      },
    );
    return () => {
      stale = true;
    };
  }, [ready, path, version]);

  return (
    <div className={styles.framed}>
      {state === 'loading' && <Loading />}
      {(state === 'broken' || state === 'tooLarge') && (
        <p className={styles.notice}>{t(`files.office.${state}`)}</p>
      )}
      <iframe
        ref={frameRef}
        className={styles.frame}
        data-hidden={state !== 'shown'}
        src="document.html"
        title={path.split('/').pop() ?? path}
      />
    </div>
  );
}
