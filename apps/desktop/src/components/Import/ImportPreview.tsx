import { useI18n } from '../../i18n';
import { issueMessage } from '../../lib/import/importText';
import type { ImportPreviewData, PreviewCell } from '../../lib/import/previewRows';
import { useScrollWindow } from './useScrollWindow';

const COLUMN_REM = 10;
/** The widest the dialog gets. */
const VIEW_REM = 56;

const EMPTY_TEXT = "''";

export function PreviewValue({ cell }: { cell: PreviewCell }) {
  const { t } = useI18n();
  switch (cell.kind) {
    case 'null':
    case 'default':
      return <span className="text-muted-foreground italic">{cell.text}</span>;
    case 'missing':
      return (
        <span className="text-muted-foreground/50" title={t('table.grid.notInDocument')}>
          —
        </span>
      );
    case 'value':
      return cell.text === '' ? <span className="text-muted-foreground/70">{EMPTY_TEXT}</span> : cell.text;
  }
}

export function ImportPreview({ data }: { data: ImportPreviewData }) {
  const { t } = useI18n();
  const { columns, rows } = data;
  const { start, end, onScroll } = useScrollWindow('x', COLUMN_REM, VIEW_REM, columns.length);
  const width = { width: `${COLUMN_REM}rem`, minWidth: `${COLUMN_REM}rem`, maxWidth: `${COLUMN_REM}rem` };
  const before = start > 0 && <td aria-hidden style={{ minWidth: `${start * COLUMN_REM}rem` }} />;
  const after = end < columns.length && (
    <td aria-hidden style={{ minWidth: `${(columns.length - end) * COLUMN_REM}rem` }} />
  );

  return (
    <div
      role="region"
      aria-label={t('import.preview.title')}
      tabIndex={0}
      onScroll={onScroll}
      className="max-h-56 overflow-auto rounded-xl border border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
    >
      <table aria-colcount={columns.length + 1} className="border-separate border-spacing-0 text-left font-mono text-data-sm">
        <thead>
          <tr className="text-muted-foreground">
            <th scope="col" className="sticky left-0 top-0 z-20 bg-popover border-b border-r border-border px-2 py-1 font-label">
              {t('import.preview.line')}
            </th>
            {before}
            {columns.slice(start, end).map((column, i) => (
              <th
                key={start + i}
                scope="col"
                title={column}
                style={width}
                className="sticky top-0 z-10 truncate bg-popover border-b border-border px-2 py-1 font-semibold"
              >
                {column}
              </th>
            ))}
            {after}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const problem = row.issues.map((issue) => issueMessage(issue, t)).join('\n');
            return (
              <tr key={row.line}>
                <th
                  scope="row"
                  title={problem || undefined}
                  className={`sticky left-0 z-10 bg-popover border-r border-b border-border/50 px-2 py-1 font-normal ${
                    problem ? 'text-rose-400' : 'text-muted-foreground'
                  }`}
                >
                  {row.line}
                </th>
                {before}
                {row.cells.slice(start, end).map((cell, i) => {
                  const message = cell.issue && issueMessage(cell.issue, t);
                  return (
                    <td
                      key={start + i}
                      title={message ?? (cell.kind === 'value' ? cell.text : undefined)}
                      style={width}
                      className={`truncate border-b border-border/50 px-2 py-1 ${
                        message ? 'bg-rose-500/15 text-rose-300' : 'text-foreground'
                      }`}
                    >
                      <PreviewValue cell={cell} />
                      {message && <span className="sr-only">{message}</span>}
                    </td>
                  );
                })}
                {after}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
