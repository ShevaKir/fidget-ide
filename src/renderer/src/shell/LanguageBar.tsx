import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useTranslation } from 'react-i18next';
import type { LanguageStat } from '../../../shared/files';
import { useLanguages } from '../store/languages';
import overlay from '../ui/Overlay.module.css';
import styles from './LanguageBar.module.css';

/** The bar shows this many languages; the rest share one gray piece. */
const BAR_LANGUAGES = 5;
const LABEL_LANGUAGES = 3;
const OTHER_COLOR = '#6B7280';

function percentOf(bytes: number, total: number): number {
  return (bytes / total) * 100;
}

/** Below 0.1% a language still shows, as GitHub does, but not as "0.0%". */
function formatPercent(value: number, locale: string): string {
  if (value < 0.1) return '<0.1%';
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)}%`;
}

function Table({ languages, total }: { languages: LanguageStat[]; total: number }) {
  const { t, i18n } = useTranslation();
  return (
    <table className={styles.table}>
      <thead>
        <tr>
          <th scope="col">{t('languages.language')}</th>
          <th scope="col">{t('languages.share')}</th>
          <th scope="col">{t('languages.files')}</th>
        </tr>
      </thead>
      <tbody>
        {languages.map((language) => (
          <tr key={language.name}>
            <td>
              <span className={styles.dot} style={{ background: language.color }} aria-hidden />
              {language.name}
            </td>
            <td>{formatPercent(percentOf(language.bytes, total), i18n.language)}</td>
            <td>{language.files}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Languages of the project as on GitHub; a click shows them all (0.2.8, D-125). */
export function LanguageBar() {
  const { t, i18n } = useTranslation();
  const stats = useLanguages((state) => state.stats);
  if (!stats || stats.totalBytes === 0) return null;
  const { languages, totalBytes } = stats;
  const shown = languages.slice(0, BAR_LANGUAGES);
  const rest = languages.slice(BAR_LANGUAGES).reduce((sum, item) => sum + item.bytes, 0);
  const label = languages
    .slice(0, LABEL_LANGUAGES)
    .map(
      (item) => `${item.name} ${formatPercent(percentOf(item.bytes, totalBytes), i18n.language)}`,
    )
    .join(' · ');

  return (
    // modal={false} skips the scroll lock, whose inline <style> the CSP blocks.
    <DropdownMenu.Root modal={false}>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          className={styles.trigger}
          aria-label={t('languages.open', { summary: label })}
        >
          <span className={styles.bar} aria-hidden>
            {shown.map((item) => (
              <span
                key={item.name}
                style={{
                  width: `${percentOf(item.bytes, totalBytes)}%`,
                  background: item.color,
                }}
              />
            ))}
            {rest > 0 && (
              <span style={{ width: `${percentOf(rest, totalBytes)}%`, background: OTHER_COLOR }} />
            )}
          </span>
          <span className={styles.label}>{label}</span>
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className={`${overlay.menu} ${styles.popup}`}
          side="top"
          align="start"
          sideOffset={6}
          aria-label={t('languages.title')}
        >
          <div className={styles.title}>{t('languages.title')}</div>
          <Table languages={languages} total={totalBytes} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
