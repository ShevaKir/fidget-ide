import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  hintDelays,
  scrollbarSizes,
  terminalFontSizes,
  zoomLevels,
  type HintDelay,
  type ScrollbarSize,
  type TerminalFontSize,
  type ZoomLevel,
} from '../../../shared/app-settings';
import { languages, type Language } from '../../../shared/i18n';
import type { NotificationSettings } from '../../../shared/notifications';
import { commands } from '../commands';
import { useAppSettings } from '../store/appSettings';
import { Input, SectionLabel, Segmented, Switch } from '../ui';
import { ClaudeSection } from './ClaudeSection';
import styles from './SettingsView.module.css';

const notificationEvents = ['permission', 'finished', 'error'] as const;
const notificationOptions = ['sound', 'trayBadge', 'onlyUnfocused'] as const;

/**
 * Saved when the field loses focus or on Enter, not on every key: a half-typed path is no shell.
 * The parent keys it by the saved value, so a change from another window starts it afresh.
 */
function ShellField({ value, onSave }: { value: string; onSave(value: string): void }) {
  const { t } = useTranslation();
  const [text, setText] = useState(value);
  const [fallback, setFallback] = useState('');
  useEffect(() => {
    void window.fidget.getDefaultShell().then(setFallback);
  }, []);
  const save = () => {
    if (text.trim() !== value) onSave(text.trim());
  };
  return (
    <Input
      className={styles.shell}
      aria-label={t('settings.terminal.shell')}
      placeholder={fallback}
      spellCheck={false}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={save}
      onKeyDown={(event) => {
        if (event.key === 'Enter') save();
      }}
    />
  );
}

/** Settings of Fidget IDE itself; Claude Code's own live in the agent overview (D-133). */
export function SettingsView() {
  const { t, i18n } = useTranslation();
  const value = useAppSettings((state) => state.value);
  const update = useAppSettings((state) => state.update);
  if (!value) return null;

  const percent = new Intl.NumberFormat(i18n.language, { style: 'percent' });
  const decimal = new Intl.NumberFormat(i18n.language);
  const notifications = value.notifications;
  const setNotification = (key: keyof NotificationSettings, checked: boolean) =>
    update({ notifications: { ...notifications, [key]: checked } });

  function row(key: keyof NotificationSettings) {
    const label = t(`settings.notifications.${key}`);
    return (
      <li key={key} className={styles.row}>
        <span className={styles.rowLabel}>{label}</span>
        <Switch
          checked={notifications[key]}
          label={label}
          onChange={(checked) => setNotification(key, checked)}
        />
      </li>
    );
  }

  return (
    <div className={styles.view}>
      <h1 className={styles.title}>{t('settings.title')}</h1>

      <section aria-label={t('settings.general')} className={styles.section}>
        <SectionLabel>{t('settings.general')}</SectionLabel>
        <ul className={styles.rows}>
          <li className={styles.row}>
            <span className={styles.rowLabel}>{t('common.language')}</span>
            <Segmented<Language>
              label={t('common.language')}
              value={i18n.language as Language}
              options={languages.map((item) => ({
                value: item,
                label: t(`settings.languageName.${item}`),
              }))}
              onChange={(language) => commands.execute('language.set', { language })}
            />
          </li>
          <li className={styles.row}>
            <span className={styles.rowLabel}>{t('settings.hints')}</span>
            <Segmented<string>
              label={t('settings.hints')}
              value={String(value.hintDelay)}
              options={hintDelays.map((delay) => ({
                value: String(delay),
                label:
                  delay === 0
                    ? t('settings.hintsOff')
                    : t('settings.seconds', { count: decimal.format(delay / 1000) }),
              }))}
              onChange={(delay) => update({ hintDelay: Number(delay) as HintDelay })}
            />
          </li>
          <li className={styles.row}>
            <span className={styles.rowLabel}>{t('settings.scrollbars')}</span>
            <Segmented<string>
              label={t('settings.scrollbars')}
              value={String(value.scrollbarSize)}
              options={scrollbarSizes.map((size) => ({
                value: String(size),
                label: String(size),
              }))}
              onChange={(size) => update({ scrollbarSize: Number(size) as ScrollbarSize })}
            />
          </li>
          <li className={styles.row}>
            <span className={styles.rowLabel}>{t('settings.zoom')}</span>
            <Segmented<string>
              label={t('settings.zoom')}
              value={String(value.zoom)}
              options={zoomLevels.map((level) => ({
                value: String(level),
                label: percent.format(level),
              }))}
              onChange={(level) => update({ zoom: Number(level) as ZoomLevel })}
            />
          </li>
        </ul>
      </section>

      <section aria-label={t('settings.notifications.title')} className={styles.section}>
        <SectionLabel>{t('settings.notifications.title')}</SectionLabel>
        <ul className={styles.rows}>{notificationEvents.map(row)}</ul>
        <ul className={styles.rows}>{notificationOptions.map(row)}</ul>
      </section>

      <ClaudeSection />

      <section aria-label={t('settings.terminal.title')} className={styles.section}>
        <SectionLabel>{t('settings.terminal.title')}</SectionLabel>
        <ul className={styles.rows}>
          <li className={styles.row}>
            <span className={styles.rowLabel}>{t('settings.terminal.fontSize')}</span>
            <Segmented<string>
              label={t('settings.terminal.fontSize')}
              value={String(value.terminalFontSize)}
              options={terminalFontSizes.map((size) => ({
                value: String(size),
                label: String(size),
              }))}
              onChange={(size) => update({ terminalFontSize: Number(size) as TerminalFontSize })}
            />
          </li>
          <li className={styles.row}>
            <span className={styles.rowLabel}>
              {t('settings.terminal.shell')}
              <span className={styles.hint}>{t('settings.terminal.shellHint')}</span>
            </span>
            <ShellField
              key={value.terminalShell}
              value={value.terminalShell}
              onSave={(terminalShell) => update({ terminalShell })}
            />
          </li>
        </ul>
      </section>
    </div>
  );
}
