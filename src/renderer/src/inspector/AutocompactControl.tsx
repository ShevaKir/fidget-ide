import { ChevronDown } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AUTOCOMPACT_PRESETS,
  MIN_AUTOCOMPACT_WINDOW,
  type AutocompactWindow,
} from '../../../shared/agent/autocompact';
import type { ContextUsage } from '../../../shared/agent/events';
import { Button, Input, Menu, MenuItem, MenuLabel } from '../ui';
import { formatTokens } from './format';
import styles from './InspectorWindow.module.css';

const THOUSAND = 1000;

interface AutocompactControlProps {
  sessionId: string;
  usage: ContextUsage | null;
  turnActive: boolean;
}

function useProjectWindow() {
  const [choice, setChoice] = useState<AutocompactWindow | null>(null);
  useEffect(() => {
    let active = true;
    void window.fidget.getAutocompact().then((value) => {
      if (active) setChoice(value);
    });
    return () => {
      active = false;
    };
  }, []);
  return [choice, setChoice] as const;
}

/**
 * The window the agent compacts at and where it came from, with a menu to change it for
 * the project. The session relaunches with the same conversation to take it (D-151).
 */
export function AutocompactControl({ sessionId, usage, turnActive }: AutocompactControlProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const [choice, setChoice] = useProjectWindow();
  const [pending, setPending] = useState(false);
  const [editing, setEditing] = useState(false);
  const [custom, setCustom] = useState('');
  const info = usage?.autocompact;
  const lockedByEnvironment = info?.source === 'environment';

  // The restart waits for the turn; once it ends the note goes.
  const [seenTurnActive, setSeenTurnActive] = useState(turnActive);
  if (seenTurnActive !== turnActive) {
    setSeenTurnActive(turnActive);
    if (!turnActive) setPending(false);
  }

  function apply(next: AutocompactWindow) {
    setChoice(next);
    setEditing(false);
    if (turnActive) setPending(true);
    void window.fidget.setAutocompact(sessionId, next);
  }

  function submitCustom(event: FormEvent) {
    event.preventDefault();
    const tokens = Math.round(Number(custom) * THOUSAND);
    if (Number.isInteger(tokens) && tokens >= MIN_AUTOCOMPACT_WINDOW) apply(tokens);
  }

  const choiceLabel = (value: AutocompactWindow) =>
    value === 'auto'
      ? t('inspector.autocompact.auto')
      : value === 'off'
        ? t('inspector.autocompact.off')
        : formatTokens(value, locale);

  let label: string;
  if (info && !info.enabled) {
    label = t('inspector.autocompact.disabled');
  } else if (info && info.threshold !== null && usage) {
    label = t('inspector.autocompact.at', {
      threshold: formatTokens(info.threshold, locale),
      window: formatTokens(usage.maxTokens, locale),
      source: t(`inspector.autocompact.source.${info.source}`),
    });
  } else {
    label = t('inspector.autocompact.choice', { choice: choiceLabel(choice ?? 'auto') });
  }
  const isCustom =
    typeof choice === 'number' && !AUTOCOMPACT_PRESETS.some((size) => size === choice);

  return (
    <div className={styles.autocompact}>
      <Menu
        trigger={
          <button
            type="button"
            className={styles.link}
            aria-label={t('inspector.autocompact.menu')}
            title={lockedByEnvironment ? t('inspector.autocompact.lockedHint') : undefined}
          >
            {label}
            {pending && ` · ${t('inspector.autocompact.pending')}`}
            <ChevronDown size={11} aria-hidden />
          </button>
        }
      >
        <MenuLabel>{t('inspector.autocompact.restartHint')}</MenuLabel>
        <MenuItem
          selected={choice === 'auto'}
          disabled={lockedByEnvironment}
          description={t('inspector.autocompact.autoHint')}
          onSelect={() => apply('auto')}
        >
          {t('inspector.autocompact.auto')}
        </MenuItem>
        {AUTOCOMPACT_PRESETS.map((size) => (
          <MenuItem
            key={size}
            selected={choice === size}
            disabled={lockedByEnvironment}
            onSelect={() => apply(size)}
          >
            {formatTokens(size, locale)}
          </MenuItem>
        ))}
        <MenuItem
          selected={isCustom}
          disabled={lockedByEnvironment}
          onSelect={() => {
            setCustom(typeof choice === 'number' ? String(choice / THOUSAND) : '');
            setEditing(true);
          }}
        >
          {isCustom
            ? t('inspector.autocompact.customValue', { size: choiceLabel(choice) })
            : t('inspector.autocompact.custom')}
        </MenuItem>
        <MenuItem
          selected={choice === 'off'}
          disabled={lockedByEnvironment}
          description={t('inspector.autocompact.offHint')}
          onSelect={() => apply('off')}
        >
          {t('inspector.autocompact.off')}
        </MenuItem>
      </Menu>
      {editing && (
        <form className={styles.autocompactForm} onSubmit={submitCustom}>
          <label className={styles.muted} htmlFor={`autocompact-${sessionId}`}>
            {t('inspector.autocompact.customLabel')}
          </label>
          <Input
            id={`autocompact-${sessionId}`}
            className={styles.autocompactInput}
            type="number"
            min={MIN_AUTOCOMPACT_WINDOW / THOUSAND}
            step={1}
            required
            autoFocus
            value={custom}
            onChange={(event) => setCustom(event.target.value)}
          />
          <Button type="submit" variant="outline" size="sm">
            {t('inspector.autocompact.apply')}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(false)}>
            {t('common.cancel')}
          </Button>
        </form>
      )}
    </div>
  );
}
