import { Layers } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import styles from './AppHeader.module.css';

export function AppHeader() {
  const { t } = useTranslation();
  return (
    <header className={styles.header}>
      <Layers size={18} className={styles.logo} aria-hidden />
      <span className={styles.name}>{t('app.name')}</span>
    </header>
  );
}
