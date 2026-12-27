import type { ImportFormat } from '@db/shared';
import { useI18n } from '../../i18n';
import { issueMessage } from '../../lib/import/importText';
import { cutText, type ImportPreviewData, type PreviewCell } from '../../lib/import/previewRows';
import { COLUMN_WIDTH, useColumnWindow } from './useColumnWindow';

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

export function ImportPreview({ data, format }: { data: ImportPreviewData; format: ImportFormat }) {
  const { t } = useI18n();
  const { columns, rows } = data;
  const { start, end, onScroll, before, after } = useColumnWindow(columns.length);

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
              {t(format === 'json' ? 'import.errors.record' : 'import.preview.line')}
            </th>
            {before}
            {columns.slice(start, end).map((column, i) => (
              <th
                key={start + i}
                scope="col"
                title={cutText(column)}
                style={COLUMN_WIDTH}
                className="sticky top-0 z-10 truncate bg-popover border-b border-border px-2 py-1 font-semibold"
              >
                {cutText(column)}
              </th>
            ))}
            {after}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const problem = row.issues.map((issue) => issueMessage(issue, t)).join('\n');
            return (
              <tr key={row.row}>
                <th
                  scope="row"
                  title={problem || undefined}
                  className={`sticky left-0 z-10 bg-popover border-r border-b border-border/50 px-2 py-1 font-normal ${
                    problem ? 'text-rose-400' : 'text-muted-foreground'
                  }`}
                >
                  {format === 'json' ? row.row + 1 : row.line}
                </th>
                {before}
                {row.cells.slice(start, end).map((cell, i) => {
                  const message = cell.issue && issueMessage(cell.issue, t);
                  return (
                    <td
                      key={start + i}
                      title={message ?? (cell.kind === 'value' ? cell.text : undefined)}
                      style={COLUMN_WIDTH}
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
