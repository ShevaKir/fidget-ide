import { ArrowUp, Bot, ImagePlus, Square, Terminal, X } from 'lucide-react';
import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import { agentMention, commands } from '../commands';
import { useDictation } from '../store/dictation';
import { useSessions } from '../store/session';
import { Button, IconButton, Menu, MenuItem, MenuLabel } from '../ui';
import { mentionSuggestions, shortDescription, sortAgents } from './agents';
import { convertImage, IMAGE_ACCEPT, imageRoute, imageUrl, readImage } from './attachments';
import {
  applyCompletion,
  filterSuggestions,
  findCompletionToken,
  insertText,
  type CompletionToken,
} from './completion';
import { MENTION_TYPE } from '../files/mentionDrag';
import { DictationControls } from './DictationControls';
import { ImageThumbnail } from './ImageViewer';
import styles from './PromptBox.module.css';
import { QueueBar } from './QueueBar';
import { SessionControls } from './SessionControls';
import { useHoldSpace } from './useHoldSpace';

interface PromptBoxProps {
  sessionId: string;
  busy: boolean;
  onStop(): void;
}

interface Suggestion {
  group: 'agents' | 'files' | 'commands';
  value: string;
  note?: string | undefined;
}

export function PromptBox({ sessionId, busy, onStop }: PromptBoxProps) {
  const { t } = useTranslation();
  const text = useSessions((state) => state.sessions[sessionId]?.draft ?? '');
  const images = useSessions((state) => state.sessions[sessionId]?.draftImages);
  const setDraft = useSessions((state) => state.setDraft);
  const addImage = useSessions((state) => state.addDraftImage);
  const removeImage = useSessions((state) => state.removeDraftImage);
  const commandNames = useSessions((state) => state.knownCommands);
  const promptHistory = useSessions((state) => state.promptHistory);
  const knownAgents = useSessions((state) => state.knownAgents);
  const external = useSessions((state) => Boolean(state.external[sessionId]));
  const canSend = Boolean(text.trim() || images?.length);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  /** After picking an agent, focus goes to the text, not back to the button. */
  const mentioned = useRef(false);
  const [files, setFiles] = useState<string[] | null>(null);
  const [token, setToken] = useState<CompletionToken | null>(null);
  const [selected, setSelected] = useState(0);
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const [notice, setNotice] = useState<'imageRejected' | 'imageFailed' | null>(null);
  /** HEIC photos and oversized pictures being converted in main (D-166). */
  const [converting, setConverting] = useState(0);
  const dictating = useDictation((state) => state.sessionId === sessionId);
  const dictationNotice = useDictation((state) =>
    state.notice?.sessionId === sessionId ? state.notice.kind : null,
  );
  const touched = useRef(false);
  const holdSpace = useHoldSpace(sessionId, () => setToken(null));

  const focusAsked = useSessions((state) => state.focusPrompt === sessionId);
  useEffect(() => {
    const input = inputRef.current;
    if (!focusAsked || !input) return;
    useSessions.setState({ focusPrompt: null });
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }, [focusAsked]);

  // The microphone must not listen on behind a tab where its button is not visible.
  useEffect(() => () => useDictation.getState().stop(sessionId), [sessionId]);

  const dictatedCaret = useDictation((state) =>
    state.caret?.sessionId === sessionId ? state.caret : null,
  );
  useEffect(() => {
    const input = inputRef.current;
    if (!dictatedCaret || !input) return;
    useDictation.setState({ caret: null });
    // Words that come while the user speaks do not take the focus from another place.
    if (dictatedCaret.final) input.focus();
    input.setSelectionRange(dictatedCaret.at, dictatedCaret.at);
    // The box is two lines high: the newest words stay in sight.
    if (dictatedCaret.at === input.value.length) input.scrollTop = input.scrollHeight;
  }, [dictatedCaret]);

  useEffect(() => {
    if (token?.kind === 'file' && files === null) {
      void window.fidget.listProjectFiles().then(setFiles);
    }
  }, [token, files]);

  // `@` mentions agents and files, each in its own group; `/` completes commands.
  const mentions =
    token?.kind === 'file' ? mentionSuggestions(knownAgents, files ?? [], token.query) : null;
  const suggestions: Suggestion[] = mentions
    ? [
        ...mentions.agents.map((agent) => ({
          group: 'agents' as const,
          value: agentMention(agent.name).slice(1),
          note: shortDescription(agent.description),
        })),
        ...mentions.files.map((file) => ({ group: 'files' as const, value: file })),
      ]
    : token
      ? filterSuggestions(commandNames, token.query).map((name) => ({
          group: 'commands' as const,
          value: name,
        }))
      : [];
  const grouped = new Set(suggestions.map((item) => item.group)).size > 1;
  const sortedAgents = sortAgents(knownAgents);

  function updateText(value: string, caret: number) {
    setDraft(sessionId, value);
    setToken(findCompletionToken(value, caret));
    setSelected(0);
  }

  function accept(value: string) {
    if (!token || !inputRef.current) return;
    const caret = inputRef.current.selectionStart;
    const result = applyCompletion(text, caret, token, value);
    setDraft(sessionId, result.text);
    setToken(null);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.setSelectionRange(result.caret, result.caret);
    });
  }

  function attach(files: File[]) {
    const routes = files.map(imageRoute);
    setNotice(routes.includes('reject') ? 'imageRejected' : null);
    files.forEach((file, index) => {
      const route = routes[index];
      if (route === 'read') void readImage(file).then((image) => addImage(sessionId, image));
      if (route !== 'convert') return;
      setConverting((count) => count + 1);
      convertImage(file)
        .then(
          (image) => addImage(sessionId, image),
          () => setNotice('imageFailed'),
        )
        .finally(() => setConverting((count) => count - 1));
    });
  }

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const pasted = [...event.clipboardData.files];
    if (pasted.length === 0) return;
    event.preventDefault();
    attach(pasted);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    // A file from the Files window becomes a mention where the caret is.
    const mention = event.dataTransfer.getData(MENTION_TYPE);
    if (mention) {
      insertAtCaret(mention);
      return;
    }
    attach([...event.dataTransfer.files]);
  }

  function insertAtCaret(value: string) {
    const input = inputRef.current;
    const caret = input?.selectionStart ?? text.length;
    const next = insertText(text, caret, value);
    setDraft(sessionId, next.text);
    requestAnimationFrame(() => {
      input?.focus();
      input?.setSelectionRange(next.caret, next.caret);
    });
  }

  function browseHistory(direction: 1 | -1): boolean {
    const next = (historyIndex ?? -1) + direction;
    if (next >= promptHistory.length) return false;
    if (next < 0) {
      setHistoryIndex(null);
      setDraft(sessionId, '');
      return true;
    }
    setHistoryIndex(next);
    setDraft(sessionId, promptHistory[next] ?? '');
    return true;
  }

  function handleSuggestionKey(event: KeyboardEvent<HTMLTextAreaElement>): boolean {
    if (suggestions.length === 0) return false;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setSelected((selected + step + suggestions.length) % suggestions.length);
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      const item = suggestions[selected];
      if (item) accept(item.value);
    } else if (event.key === 'Escape') {
      setToken(null);
    } else {
      return false;
    }
    event.preventDefault();
    return true;
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (holdSpace.onKeyDown(event)) return;
    if (handleSuggestionKey(event)) return;
    if (event.key === 'Escape') event.currentTarget.blur();

    const { selectionStart, selectionEnd } = event.currentTarget;
    const atStart = selectionStart === 0 && selectionEnd === 0;
    const showingHistory = historyIndex !== null;
    if (event.key === 'ArrowUp' && (atStart || text === '' || showingHistory)) {
      if (browseHistory(1)) event.preventDefault();
      return;
    }
    if (event.key === 'ArrowDown' && showingHistory) {
      browseHistory(-1);
      event.preventDefault();
      return;
    }

    // isComposing keeps Enter from sending while an IME is active.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    send();
  }

  function send() {
    // Enter ends the dictation first: its text still has to come and be read.
    if (dictating) {
      useDictation.getState().stop(sessionId);
      return;
    }
    if (!canSend) return;
    commands.execute('prompt.send', { id: sessionId });
    setHistoryIndex(null);
    setToken(null);
    setNotice(null);
    useDictation.getState().clearNotice();
  }

  return (
    <div className={styles.wrap}>
      <QueueBar sessionId={sessionId} />
      {external && (
        <p className={styles.external} role="status">
          <Terminal size={13} aria-hidden />
          {t('session.externalNotice')}
        </p>
      )}
      <div
        className={styles.box}
        onDrop={handleDrop}
        onDragOver={(event) => event.preventDefault()}
      >
        {suggestions.length > 0 && (
          <ul className={styles.suggestions} role="listbox" aria-label={t('session.suggestions')}>
            {suggestions.map((item, index) => (
              <Fragment key={`${item.group}:${item.value}`}>
                {grouped && suggestions[index - 1]?.group !== item.group && (
                  <li role="presentation" className={styles.suggestionGroup}>
                    {t(`session.mentionGroup.${item.group}`)}
                  </li>
                )}
                <li role="option" aria-selected={index === selected}>
                  <button
                    type="button"
                    tabIndex={-1}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      accept(item.value);
                    }}
                  >
                    {item.group === 'commands' ? '/' : '@'}
                    {item.value}
                    {item.note && <span className={styles.suggestionNote}>{item.note}</span>}
                  </button>
                </li>
              </Fragment>
            ))}
          </ul>
        )}
        {images && images.length > 0 && (
          <div className={styles.images}>
            {images.map((image, index) => (
              <div key={image.data.slice(-32) + index} className={styles.image}>
                <ImageThumbnail url={imageUrl(image)} />
                <button
                  type="button"
                  aria-label={t('session.removeImage')}
                  onClick={() => removeImage(sessionId, index)}
                >
                  <X size={11} aria-hidden />
                </button>
              </div>
            ))}
          </div>
        )}
        <textarea
          ref={inputRef}
          className={styles.input}
          rows={2}
          value={text}
          // The words still change while they are heard; typing among them would be lost.
          readOnly={dictating}
          aria-label={t('session.promptLabel')}
          placeholder={t('session.promptPlaceholder')}
          onChange={(event) => updateText(event.target.value, event.target.selectionStart)}
          onSelect={() => {
            touched.current = true;
          }}
          onKeyDown={handleKeyDown}
          onKeyUp={holdSpace.onKeyUp}
          onBlur={holdSpace.onBlur}
          onPaste={handlePaste}
        />
        {converting > 0 && <p className={styles.pending}>{t('session.imageConverting')}</p>}
        {notice && <p className={styles.notice}>{t(`session.${notice}`)}</p>}
        {dictationNotice && <p className={styles.notice}>{t(`session.${dictationNotice}`)}</p>}
        <div className={styles.toolbar}>
          <IconButton
            aria-label={t('session.attachImage')}
            onClick={() => fileInputRef.current?.click()}
          >
            <ImagePlus size={15} aria-hidden />
          </IconButton>
          <input
            ref={fileInputRef}
            type="file"
            accept={IMAGE_ACCEPT}
            multiple
            hidden
            aria-label={t('session.attachImage')}
            onChange={(event) => {
              attach([...(event.target.files ?? [])]);
              event.target.value = '';
            }}
          />
          <Menu
            onCloseAutoFocus={(event) => {
              if (!mentioned.current) return;
              mentioned.current = false;
              event.preventDefault();
              const input = inputRef.current;
              if (!input) return;
              input.focus();
              input.setSelectionRange(input.value.length, input.value.length);
            }}
            trigger={
              <IconButton aria-label={t('session.mentionAgent')}>
                <Bot size={15} aria-hidden />
              </IconButton>
            }
          >
            {knownAgents.length === 0 ? (
              <MenuItem disabled>{t('session.agentsLater')}</MenuItem>
            ) : (
              sortedAgents.map((agent, index) => [
                sortedAgents[index - 1]?.source !== agent.source && (
                  <MenuLabel key={`label:${agent.source ?? ''}`}>
                    {t(`inspector.tools.agentSource.${agent.source ?? 'builtin'}`)}
                  </MenuLabel>
                ),
                <MenuItem
                  key={agent.name}
                  description={shortDescription(agent.description)}
                  onSelect={() => {
                    mentioned.current = true;
                    commands.execute('prompt.mentionAgent', { id: sessionId, name: agent.name });
                  }}
                >
                  {agent.name}
                </MenuItem>,
              ])
            )}
          </Menu>
          <DictationControls
            sessionId={sessionId}
            // In a box nobody has touched yet the caret stands before the text.
            caret={() => (touched.current ? inputRef.current?.selectionStart : undefined)}
          />
          <SessionControls sessionId={sessionId} />
          {/* During the turn Send queues the message, so it shows only when there is one. */}
          {(!busy || canSend) && (
            <Button
              variant="primary"
              size="sm"
              disabled={!canSend || external}
              onClick={() => {
                send();
                inputRef.current?.focus();
              }}
            >
              <ArrowUp size={12} aria-hidden />
              {t('session.send')}
            </Button>
          )}
          {/* Last, so it does not move from under the pointer when Send appears. */}
          {busy && (
            <Button variant="danger" size="sm" className={styles.stop} onClick={onStop}>
              <Square size={12} aria-hidden />
              {t('session.stop')}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
