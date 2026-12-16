import { useVirtualizer } from '@tanstack/react-virtual';
import { Terminal } from 'lucide-react';
import { memo, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { waitingToolIds, type TranscriptItem } from '../../../shared/agent/transcript';
import { commands } from '../commands';
import { useClaudeReadiness } from '../shell/ClaudeNotice';
import { useSessions } from '../store/session';
import { Button, StatusDot, TabToolbar } from '../ui';
import { CopyButton } from './CopyButton';
import { Markdown } from './Markdown';
import { PermissionCard } from './PermissionCard';
import { ActivityLine } from './ActivityLine';
import { PromptBox } from './PromptBox';
import { QuestionCard } from './QuestionCard';
import styles from './SessionView.module.css';
import { ThinkingRow } from './ThinkingRow';
import { ToolRow } from './ToolRow';
import { usePermissionHotkeys } from './usePermissionHotkeys';

/** Within this distance of the end, the stream keeps following new output. */
const FOLLOW_THRESHOLD_PX = 48;
const ESTIMATED_ROW_PX = 40;
/** An answer has a row of actions under it, such as Copy. */
const ESTIMATED_ANSWER_PX = 58;
const STREAM_PADDING_PX = 16;

/**
 * An empty session in a project without CLAUDE.md: the agent can write one with `/init`
 * (spec 4.15). Asked once per opened session; after `/init` the stream is no longer empty.
 */
function InstructionsOffer({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation();
  const ready = useClaudeReadiness() === 'ready';
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let current = true;
    void window.fidget.hasProjectInstructions().then((found) => {
      if (current) setMissing(!found);
    });
    return () => {
      current = false;
    };
  }, []);

  if (!missing || !ready) return null;
  return (
    <div className={styles.offer} role="group" aria-label={t('session.instructionsOffer.title')}>
      <span className={styles.offerTitle}>{t('session.instructionsOffer.title')}</span>
      <p className={styles.offerText}>{t('session.instructionsOffer.body')}</p>
      <Button
        variant="memory"
        size="sm"
        onClick={() => commands.execute('session.createInstructions', { id: sessionId })}
      >
        {t('session.instructionsOffer.create')}
      </Button>
    </div>
  );
}

/** Memoized: a long turn updates the stream many times a second. */
const Answer = memo(function Answer({ text, streaming }: { text: string; streaming: boolean }) {
  return (
    <div className={styles.assistant}>
      <Markdown text={text} streaming={streaming} />
      {/* The answer is whole only when the turn moves on. The row keeps its height
          meanwhile, so the end of a turn does not resize the stream under the reader. */}
      <div className={styles.answerActions}>{!streaming && <CopyButton text={text} />}</div>
    </div>
  );
});

interface ItemProps {
  item: TranscriptItem;
  sessionId: string;
  streaming: boolean;
  waiting: boolean;
}

function Item({ item, sessionId, streaming, waiting }: ItemProps) {
  const { t } = useTranslation();
  switch (item.kind) {
    case 'user':
      return (
        <div className={styles.user}>
          {item.images?.map((url) => (
            <img key={url.slice(-32)} className={styles.image} src={url} alt="" />
          ))}
          {item.text}
        </div>
      );
    case 'assistant':
      return <Answer text={item.text} streaming={streaming} />;
    case 'thinking':
      return <ThinkingRow text={item.text} durationMs={item.durationMs} />;
    case 'tool':
      return <ToolRow item={item} waiting={waiting} />;
    case 'permission':
      return <PermissionCard item={item} sessionId={sessionId} />;
    case 'question':
      return <QuestionCard item={item} sessionId={sessionId} />;
    case 'stopped':
      return <div className={styles.stopped}>{t('session.stopped')}</div>;
    case 'compacted':
      return item.pending ? (
        <div className={styles.compacting} role="status">
          <StatusDot status="running" />
          {t('session.compacting')}
        </div>
      ) : (
        <div className={styles.stopped}>{t('session.compacted')}</div>
      );
    case 'error':
      return <div className={styles.error}>{item.text}</div>;
  }
}

const NO_ITEMS: TranscriptItem[] = [];

export function SessionView({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation();
  const items = useSessions((state) => state.sessions[sessionId]?.items ?? NO_ITEMS);
  const turnActive = useSessions((state) => state.sessions[sessionId]?.turnActive ?? false);
  const clearedFrom = useSessions((state) => state.sessions[sessionId]?.clearedFrom);
  const interrupt = useSessions((state) => state.interrupt);
  const title = useSessions((state) => state.sessions[sessionId]?.title);
  // Resuming in a terminal next to the one already running would start a second process.
  const inTerminal = useSessions((state) => state.external[sessionId] !== undefined);

  usePermissionHotkeys(sessionId);

  const scrollRef = useRef<HTMLDivElement>(null);
  const following = useRef(true);

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) =>
      items[index]?.kind === 'assistant' ? ESTIMATED_ANSWER_PX : ESTIMATED_ROW_PX,
    getItemKey: (index) => items[index]?.id ?? index,
    overscan: 8,
    paddingStart: STREAM_PADDING_PX,
    paddingEnd: STREAM_PADDING_PX,
  });

  useEffect(() => {
    if (following.current && items.length > 0) {
      virtualizer.scrollToIndex(items.length - 1, { align: 'end' });
    }
  }, [items, virtualizer]);

  function handleScroll() {
    const element = scrollRef.current;
    if (!element) return;
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight;
    following.current = distance < FOLLOW_THRESHOLD_PX;
  }

  const lastId = items.at(-1)?.id;
  const waitingTools = waitingToolIds(items);

  return (
    <div className={styles.session}>
      {items.length > 0 && !inTerminal && (
        <TabToolbar label={title ?? t('session.new')}>
          <Button
            variant="ghost"
            size="sm"
            // Moving mid-turn would stop the agent, maybe before the CLI saved anything.
            disabled={turnActive}
            title={turnActive ? t('session.continueAfterTurn') : undefined}
            onClick={() => commands.execute('session.continueInTerminal', { id: sessionId })}
          >
            <Terminal size={12} aria-hidden />
            {t('session.continueInTerminal')}
          </Button>
        </TabToolbar>
      )}
      <div ref={scrollRef} className={styles.scroll} onScroll={handleScroll}>
        {items.length === 0 ? (
          <>
            {clearedFrom && (
              <p className={styles.startedOver}>
                {t('session.startedOver')}{' '}
                <button
                  type="button"
                  className={styles.startedOverLink}
                  onClick={() =>
                    void commands.executeAsync('session.openPast', { id: clearedFrom.id })
                  }
                >
                  {clearedFrom.title
                    ? t('session.quotedTitle', { title: clearedFrom.title })
                    : t('session.previous')}
                </button>
              </p>
            )}
            <p className={styles.empty}>{t('session.empty')}</p>
            <InstructionsOffer sessionId={sessionId} />
          </>
        ) : (
          <div
            className={styles.stream}
            role="log"
            aria-label={t('session.stream')}
            ref={(element) => {
              if (element) element.style.height = `${virtualizer.getTotalSize()}px`;
            }}
          >
            {virtualizer.getVirtualItems().map((row) => {
              const item = items[row.index];
              if (!item) return null;
              return (
                <div
                  key={row.key}
                  ref={(element) => {
                    if (!element) return;
                    element.style.transform = `translateY(${row.start}px)`;
                    virtualizer.measureElement(element);
                  }}
                  data-index={row.index}
                  data-kind={item.kind}
                  className={styles.row}
                >
                  <Item
                    item={item}
                    sessionId={sessionId}
                    streaming={turnActive && item.id === lastId}
                    waiting={waitingTools.has(item.id)}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
      <ActivityLine sessionId={sessionId} />
      <PromptBox
        key={sessionId}
        sessionId={sessionId}
        busy={turnActive}
        onStop={() => interrupt(sessionId)}
      />
    </div>
  );
}
