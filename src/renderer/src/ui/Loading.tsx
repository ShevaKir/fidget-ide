import { LoaderCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import styles from './Loading.module.css';

/** Shown only when loading takes longer than this, so a fast file does not flash. */
const DELAY_MS = 150;

interface LoadingProps {
  /** Text under the spinner; "Loading…" when omitted. */
  label?: string;
  /** Shows at once: for work that is known to be long and blocks the page. */
  immediate?: boolean;
}

/** A spinner in the middle of the area, over whatever is drawn under it. */
export function Loading({ label, immediate = false }: LoadingProps) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(immediate);

  useEffect(() => {
    if (immediate) return;
    const timer = setTimeout(() => setShown(true), DELAY_MS);
    return () => clearTimeout(timer);
  }, [immediate]);

  if (!shown) return null;
  return (
    <div className={styles.loading} role="status">
      {/* The box spins, not the SVG: only a box spin runs on the compositor and goes on
          while a long parse holds the page. */}
      <span className={styles.spinner} aria-hidden>
        <LoaderCircle size={22} />
      </span>
      <span>{label ?? t('common.loading')}</span>
    </div>
  );
}
