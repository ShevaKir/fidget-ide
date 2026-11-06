import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { commands } from '../commands';
import { useLayout, type CenterTab } from '../store/layout';
import { Tabs } from '../ui';
import styles from './CenterArea.module.css';

const UiKit = import.meta.env.DEV
  ? lazy(() => import('../dev/UiKit').then((module) => ({ default: module.UiKit })))
  : null;

function TabContent({ tab }: { tab: CenterTab | undefined }) {
  const { t } = useTranslation();
  if (tab?.kind === 'kit' && UiKit) {
    return (
      <Suspense>
        <UiKit />
      </Suspense>
    );
  }
  if (!tab) return null;
  return <p className={styles.welcome}>{t('shell.welcome')}</p>;
}

export function CenterArea() {
  const { t } = useTranslation();
  const tabs = useLayout((state) => state.tabs);
  const activeTabId = useLayout((state) => state.activeTabId);

  return (
    <main className={styles.center}>
      {tabs.length > 0 && (
        <Tabs
          label={t('shell.openTabs')}
          activeId={activeTabId}
          items={tabs.map((tab) => ({
            id: tab.id,
            label: t(`shell.tab.${tab.kind}`),
            closable: true,
          }))}
          onSelect={(id) => commands.execute('tab.activate', { id })}
          onClose={(id) => commands.execute('tab.close', { id })}
        />
      )}
      <div className={styles.content}>
        <TabContent tab={tabs.find((tab) => tab.id === activeTabId)} />
      </div>
    </main>
  );
}
