import readXlsxFile from 'read-excel-file/browser';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loading, Segmented } from '../ui';
import styles from './OfficePreview.module.css';
import { DataTable, MAX_ROWS } from './TablePreview';

type Sheet = { name: string; rows: unknown[][] };
type Loaded = { kind: 'sheets'; sheets: Sheet[] } | { kind: 'failed'; reason: string } | null;

/**
 * An Excel workbook, one sheet at a time (0.3.3+). Cells show the values Excel saved
 * with the file: formulas are not recalculated, charts and formatting are not shown.
 */
export function SheetPreview({ path, version }: { path: string; version: number }) {
  const { t, i18n } = useTranslation();
  const [loaded, setLoaded] = useState<Loaded>(null);
  const [current, setCurrent] = useState('');

  useEffect(() => {
    let stale = false;
    void (async () => {
      try {
        const content = await window.fidget.readProjectBinary(path);
        if (content.kind === 'tooLarge') {
          if (!stale) setLoaded({ kind: 'failed', reason: 'tooLarge' });
          return;
        }
        const buffer = content.data.buffer.slice(
          content.data.byteOffset,
          content.data.byteOffset + content.data.byteLength,
        ) as ArrayBuffer;
        const sheets = await readXlsxFile(buffer);
        if (stale) return;
        setLoaded({
          kind: 'sheets',
          sheets: sheets.map(({ sheet, data }) => ({
            name: sheet,
            rows: data.slice(0, MAX_ROWS + 1),
          })),
        });
      } catch {
        if (!stale) setLoaded({ kind: 'failed', reason: 'broken' });
      }
    })();
    return () => {
      stale = true;
    };
  }, [path, version]);

  const sheet =
    loaded?.kind === 'sheets'
      ? (loaded.sheets.find((item) => item.name === current) ?? loaded.sheets[0])
      : undefined;
  // Dates follow the interface language; the rest shows as Excel saved it.
  const rows = useMemo(() => {
    const dates = new Intl.DateTimeFormat(i18n.language);
    return (sheet?.rows ?? []).map((row) =>
      row.map((cell) =>
        cell === null || cell === undefined
          ? ''
          : cell instanceof Date
            ? dates.format(cell)
            : String(cell),
      ),
    );
  }, [sheet, i18n.language]);

  if (loaded?.kind === 'failed')
    return <p className={styles.notice}>{t(`files.office.${loaded.reason}`)}</p>;
  if (loaded?.kind !== 'sheets') return <Loading />;

  return (
    <div className={styles.sheets}>
      {loaded.sheets.length > 1 && (
        <div className={styles.toolbar}>
          <Segmented
            label={t('files.office.sheets')}
            value={sheet?.name ?? ''}
            options={loaded.sheets.map((item) => ({ value: item.name, label: item.name }))}
            onChange={setCurrent}
          />
        </div>
      )}
      {sheet && <DataTable rows={rows} />}
    </div>
  );
}
