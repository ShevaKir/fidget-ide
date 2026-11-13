import { Bot, ImagePlus, Square, X } from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import { agentMention, commands } from '../commands';
import { useSessions } from '../store/session';
import { Button, IconButton, Menu, MenuItem } from '../ui';
import { shortDescription } from './agents';
import { imageUrl, isSupportedImage, readImage } from './attachments';
import {
  applyCompletion,
  filterSuggestions,
  findCompletionToken,
  type CompletionToken,
} from './completion';
import styles from './PromptBox.module.css';
import { QueueBar } from './QueueBar';
import { SessionControls } from './SessionControls';

interface PromptBoxProps {
  sessionId: string;
  busy: boolean;
  onStop(): void;
}

export function PromptBox({ sessionId, busy, onStop }: PromptBoxProps) {
  const { t } = useTranslation();
  const text = useSessions((state) => state.sessions[sessionId]?.draft ?? '');
  const images = useSessions((state) => state.sessions[sessionId]?.draftImages);
  const setDraft = useSessions((state) => state.setDraft);
  const addImage = useSessions((state) => state.addDraftImage);
  const removeImage = useSessions((state) => state.removeDraftImage);
  const submit = useSessions((state) => state.submit);
  const commandNames = useSessions((state) => state.knownCommands);
  const promptHistory = useSessions((state) => state.promptHistory);
  const knownAgents = useSessions((state) => state.knownAgents);

  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  /** After picking an agent, focus goes to the text, not back to the button. */
  const mentioned = useRef(false);
  const [files, setFiles] = useState<string[] | null>(null);
  const [token, setToken] = useState<CompletionToken | null>(null);
  const [selected, setSelected] = useState(0);
  const [historyIndex, setHistoryIndex] = useState<number | null>(null);
  const [notice, setNotice] = useState(false);

  useEffect(() => {
    if (token?.kind === 'file' && files === null) {
      void window.fidget.listProjectFiles().then(setFiles);
    }
  }, [token, files]);

  // `@` offers subagents first, then files: both are mentions the CLI understands.
  const agentValues = knownAgents.map((agent) => agentMention(agent.name).slice(1));
  const source = token?.kind === 'file' ? [...agentValues, ...(files ?? [])] : commandNames;
  const descriptions = new Map(
    knownAgents.map((agent) => [
      agentMention(agent.name).slice(1),
      shortDescription(agent.description),
    ]),
  );
  const suggestions = token ? filterSuggestions(source, token.query) : [];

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
    const supported = files.filter(isSupportedImage);
    setNotice(supported.length < files.length);
    for (const file of supported) {
      void readImage(file).then((image) => addImage(sessionId, image));
    }
  }

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const pasted = [...event.clipboardData.files];
    if (pasted.length === 0) return;
    event.preventDefault();
    attach(pasted);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    attach([...event.dataTransfer.files]);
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
      const value = suggestions[selected];
      if (value) accept(value);
    } else if (event.key === 'Escape') {
      setToken(null);
    } else {
      return false;
    }
    event.preventDefault();
    return true;
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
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
    if (!text.trim() && !images?.length) return;
    submit(sessionId);
    setHistoryIndex(null);
    setToken(null);
    setNotice(false);
  }

  return (
    <div className={styles.wrap}>
      <QueueBar sessionId={sessionId} />
      <div
        className={styles.box}
        onDrop={handleDrop}
        onDragOver={(event) => event.preventDefault()}
      >
        {suggestions.length > 0 && (
          <ul className={styles.suggestions} role="listbox" aria-label={t('session.suggestions')}>
            {suggestions.map((value, index) => (
              <li key={value} role="option" aria-selected={index === selected}>
                <button
                  type="button"
                  tabIndex={-1}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    accept(value);
                  }}
                >
                  {token?.kind === 'file' ? '@' : '/'}
                  {value}
                  {token?.kind === 'file' && descriptions.get(value) && (
                    <span className={styles.suggestionNote}>{descriptions.get(value)}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
        {images && images.length > 0 && (
          <div className={styles.images}>
            {images.map((image, index) => (
              <div key={image.data.slice(-32) + index} className={styles.image}>
                <img src={imageUrl(image)} alt={t('session.attachedImage')} />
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
          aria-label={t('session.promptLabel')}
          placeholder={t('session.promptPlaceholder')}
          onChange={(event) => updateText(event.target.value, event.target.selectionStart)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
        />
        {notice && <p className={styles.notice}>{t('session.imageRejected')}</p>}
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
            accept="image/png,image/jpeg,image/gif,image/webp"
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
              knownAgents.map((agent) => (
                <MenuItem
                  key={agent.name}
                  description={shortDescription(agent.description)}
                  onSelect={() => {
                    mentioned.current = true;
                    commands.execute('prompt.mentionAgent', { id: sessionId, name: agent.name });
                  }}
                >
                  {agent.name}
                </MenuItem>
              ))
            )}
          </Menu>
          <SessionControls sessionId={sessionId} />
          {busy && (
            <Button variant="danger" size="sm" onClick={onStop}>
              <Square size={12} aria-hidden />
              {t('session.stop')}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
