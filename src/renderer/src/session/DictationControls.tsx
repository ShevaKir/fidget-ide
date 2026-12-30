import { ChevronDown, Mic, Square } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { dictationLanguages } from '../../../shared/dictation';
import { commands } from '../commands';
import { useAppSettings } from '../store/appSettings';
import { useDictation } from '../store/dictation';
import { Button, IconButton, Menu, MenuItem, Tooltip } from '../ui';
import styles from './DictationControls.module.css';

/** The microphone and the language it listens in (D-174). */
export function DictationControls({
  sessionId,
  caret,
}: {
  sessionId: string;
  /** Where the words go; the end of the draft when not known. */
  caret(): number | undefined;
}) {
  const { t } = useTranslation();
  const phase = useDictation((state) => state.phase);
  const mine = useDictation((state) => state.sessionId === sessionId);
  const language = useAppSettings((state) => state.value?.dictationLanguage ?? 'en');
  const update = useAppSettings((state) => state.update);

  // Red only once the microphone is open: words said before that would be lost.
  const listening = mine && phase === 'recording';
  const waiting = mine && (phase === 'starting' || phase === 'recognizing');
  const label =
    mine && phase === 'recognizing' ? 'recognizing' : listening ? 'stopDictation' : 'dictate';

  return (
    <div
      role="group"
      aria-label={t('session.dictation')}
      className={`${styles.group} ${listening ? styles.listening : ''}`}
    >
      <Tooltip content={t(listening ? 'session.stopDictation' : 'session.dictateHint')}>
        <IconButton
          aria-label={t(`session.${label}`)}
          className={`${styles.dictate} ${waiting ? styles.waiting : ''}`}
          disabled={phase !== 'idle' && !listening}
          // Keeps the caret in the prompt, where the text goes.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => commands.execute('prompt.dictate', { id: sessionId, at: caret() })}
        >
          <Mic size={15} aria-hidden className={styles.mic} />
          <Square size={11} aria-hidden className={styles.stopIcon} />
        </IconButton>
      </Tooltip>
      <Menu
        trigger={
          <Button
            variant="ghost"
            size="sm"
            className={styles.language}
            aria-label={t('session.dictationLanguage')}
            disabled={phase !== 'idle'}
          >
            {language === 'auto' ? t('session.dictationLanguages.auto') : language.toUpperCase()}
            <ChevronDown size={12} aria-hidden />
          </Button>
        }
      >
        {dictationLanguages.map((code) => (
          <MenuItem
            key={code}
            selected={code === language}
            description={code === 'auto' ? t('session.dictationAutoHint') : undefined}
            onSelect={() => update({ dictationLanguage: code })}
          >
            {t(`session.dictationLanguages.${code}`)}
          </MenuItem>
        ))}
      </Menu>
    </div>
  );
}
