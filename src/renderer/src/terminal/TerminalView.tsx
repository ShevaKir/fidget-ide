import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_TERMINAL_FONT_SIZE } from '../../../shared/app-settings';
import type { TerminalReply, TerminalRequest } from '../../../shared/terminal';
import { useAppSettings } from '../store/appSettings';
import { attachTerminal } from '../store/terminals';
import styles from './TerminalView.module.css';

/**
 * A terminal tab (0.3.1, D-126). It stays mounted while another tab is active, so the
 * shell's output keeps flowing into xterm and nothing is lost.
 */
export function TerminalView({ id, active }: { id: string; active: boolean }) {
  const { t } = useTranslation();
  const frameRef = useRef<HTMLIFrameElement>(null);
  const ready = useRef(false);
  const queue = useRef<TerminalRequest[]>([]);
  const fontSize = useAppSettings(
    (state) => state.value?.terminalFontSize ?? DEFAULT_TERMINAL_FONT_SIZE,
  );

  useEffect(() => {
    const post = (request: TerminalRequest) => {
      if (ready.current) frameRef.current?.contentWindow?.postMessage(request, '*');
      else queue.current.push(request);
    };
    function handle(event: MessageEvent<TerminalReply>) {
      if (event.source !== frameRef.current?.contentWindow) return;
      const message = event.data;
      if (message.type === 'input') window.fidget.writeTerminal(id, message.data);
      else {
        window.fidget.resizeTerminal(id, { cols: message.cols, rows: message.rows });
        if (message.type === 'ready') {
          ready.current = true;
          for (const request of queue.current) {
            frameRef.current?.contentWindow?.postMessage(request, '*');
          }
          queue.current = [];
        }
      }
    }
    window.addEventListener('message', handle);
    const detach = attachTerminal(
      id,
      (data) => post({ type: 'data', data }),
      (code) => post({ type: 'exit', code }),
    );
    return () => {
      window.removeEventListener('message', handle);
      detach();
    };
  }, [id]);

  useEffect(() => {
    const request: TerminalRequest = { type: 'font', size: fontSize };
    if (ready.current) frameRef.current?.contentWindow?.postMessage(request, '*');
    else queue.current.push(request);
  }, [fontSize]);

  // The shown tab takes the keyboard, so typing goes straight to the shell.
  useEffect(() => {
    if (!active) return;
    const request: TerminalRequest = { type: 'focus' };
    frameRef.current?.focus();
    if (ready.current) frameRef.current?.contentWindow?.postMessage(request, '*');
    else queue.current.push(request);
  }, [active]);

  return (
    <iframe
      ref={frameRef}
      className={styles.frame}
      data-hidden={!active}
      src="terminal.html"
      title={t('terminal.title')}
    />
  );
}
