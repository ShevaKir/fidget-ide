import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { extensionOf, parseTable } from './preview';
import styles from './TablePreview.module.css';

/** More rows make the tab slow; the source view still has all of them. */
export const MAX_ROWS = 2000;

/** Rows as a table; the first row is the header. Shows up to `MAX_ROWS`. */
export function DataTable({ rows }: { rows: string[][] }) {
  const { t } = useTranslation();
  const [header, ...body] = rows;
  const shown = body.slice(0, MAX_ROWS - 1);

  return (
    <div className={styles.scroll}>
      <table className={styles.table}>
        {header && (
          <thead>
            <tr>
              {header.map((cell, index) => (
                <th key={index}>{cell}</th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {shown.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell, index) => (
                <td key={index}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > MAX_ROWS && (
        <p className={styles.more}>{t('files.preview.moreRows', { count: MAX_ROWS - 1 })}</p>
      )}
    </div>
  );
}

/** CSV and TSV as a table. */
export function TablePreview({ path, text }: { path: string; text: string }) {
  const rows = useMemo(
    () => parseTable(text, extensionOf(path) === 'tsv' ? '\t' : ',', MAX_ROWS + 1),
    [path, text],
  );
  return <DataTable rows={rows} />;
}
