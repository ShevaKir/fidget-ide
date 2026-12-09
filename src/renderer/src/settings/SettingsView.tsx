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
import { settingsSections, useAppSettings, type SettingsSection } from '../store/appSettings';
import { Input, Segmented, Switch } from '../ui';
import { EnvironmentSection } from './EnvironmentSection';
import { VariablesSection } from './VariablesSection';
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

function GeneralSection() {
  const { t, i18n } = useTranslation();
  const value = useAppSettings((state) => state.value);
  const update = useAppSettings((state) => state.update);
  if (!value) return null;
  const percent = new Intl.NumberFormat(i18n.language, { style: 'percent' });
  const decimal = new Intl.NumberFormat(i18n.language);
  return (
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
          options={scrollbarSizes.map((size) => ({ value: String(size), label: String(size) }))}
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
  );
}

function NotificationsSection() {
  const { t } = useTranslation();
  const value = useAppSettings((state) => state.value);
  const update = useAppSettings((state) => state.update);
  if (!value) return null;
  const notifications = value.notifications;

  function row(key: keyof NotificationSettings) {
    const label = t(`settings.notifications.${key}`);
    return (
      <li key={key} className={styles.row}>
        <span className={styles.rowLabel}>{label}</span>
        <Switch
          checked={notifications[key]}
          label={label}
          onChange={(checked) => update({ notifications: { ...notifications, [key]: checked } })}
        />
      </li>
    );
  }
  return (
    <>
      <ul className={styles.rows}>{notificationEvents.map(row)}</ul>
      <ul className={styles.rows}>{notificationOptions.map(row)}</ul>
    </>
  );
}

function TerminalSection() {
  const { t } = useTranslation();
  const value = useAppSettings((state) => state.value);
  const update = useAppSettings((state) => state.update);
  if (!value) return null;
  return (
    <ul className={styles.rows}>
      <li className={styles.row}>
        <span className={styles.rowLabel}>{t('settings.terminal.fontSize')}</span>
        <Segmented<string>
          label={t('settings.terminal.fontSize')}
          value={String(value.terminalFontSize)}
          options={terminalFontSizes.map((size) => ({ value: String(size), label: String(size) }))}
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
  );
}

function SectionContent({ section }: { section: SettingsSection }) {
  if (section === 'general') return <GeneralSection />;
  if (section === 'notifications') return <NotificationsSection />;
  if (section === 'terminal') return <TerminalSection />;
  if (section === 'variables') return <VariablesSection />;
  return <EnvironmentSection />;
}

/**
 * Settings of Fidget IDE itself; Claude Code's own live in the agent overview (D-133).
 * A menu of sections on the left, the chosen one on the right (D-147).
 */
export function SettingsView() {
  const { t } = useTranslation();
  const loaded = useAppSettings((state) => state.value !== null);
  const section = useAppSettings((state) => state.section);
  if (!loaded) return null;
  const title = t(`settings.section.${section}`);

  return (
    <div className={styles.view}>
      <nav className={styles.menu} aria-label={t('settings.title')}>
        <h1 className={styles.title}>{t('settings.title')}</h1>
        <ul className={styles.menuList}>
          {settingsSections.map((item) => (
            <li key={item}>
              <button
                type="button"
                className={styles.menuItem}
                aria-current={item === section ? 'page' : undefined}
                onClick={() => commands.execute('settings.open', { section: item })}
              >
                {t(`settings.section.${item}`)}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <section key={section} aria-label={title} className={styles.page}>
        <h2 className={styles.pageTitle}>{title}</h2>
        <SectionContent section={section} />
      </section>
    </div>
  );
}
