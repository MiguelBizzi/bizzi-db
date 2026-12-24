import { useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { exportReveal, exportSaveFile } from '@db/core';
import type { DocumentCommandResult, QueryErrorPosition } from '@db/shared';
import { flattenTree, treeKey, type TreeRow } from '../../lib/document/docTree';
import { resultDocuments, resultExportFile, resultSummary } from '../../lib/document/documentResults';
import { invokeErrorMessage } from '../../lib/invokeError';
import { toast } from '../../lib/toast';
import { useAppearanceValue } from '../../lib/appearance/appearance';
import { documentRowHeight } from '../../lib/gridMetrics';
import { useI18n, type T } from '../../i18n';
import { QueryErrorCard } from '../SqlEditor/QueryErrorCard';
import { useGridWindow } from '../TableView/useGridWindow';
import { DocumentResultRow } from './DocumentResultRow';

const NO_COLUMNS = [0];
const NO_TOGGLES: ReadonlySet<string> = new Set();
// A panel shows at most this many rows before it scrolls, so several results fit one view.
const PANEL_MAX_ROWS = 14;

interface DocumentResultsViewProps {
  results: DocumentCommandResult[];
  /** The text that was run, which error positions refer to. */
  runText: string;
  isLoading: boolean;
  exportName: string;
  onJump: (position: QueryErrorPosition) => void;
}

function ReadOnlyTree({ result }: { result: DocumentCommandResult }) {
  const { t } = useI18n();
  const portRef = useRef<HTMLDivElement>(null);
  const [toggled, setToggled] = useState<ReadonlySet<string>>(NO_TOGGLES);
  const documents = useMemo(() => resultDocuments(result), [result]);
  const rows = useMemo(() => flattenTree(documents, toggled, t), [documents, toggled, t]);
  const rowHeight = documentRowHeight(useAppearanceValue((preferences) => preferences.codeSize));
  const range = useGridWindow({
    portRef,
    rowCount: rows.length,
    offsets: NO_COLUMNS,
    leadingWidth: 0,
    rowHeight,
    headerHeight: 0,
  });

  const toggle = (row: TreeRow) => {
    const key = treeKey(row.docIndex, row.path);
    setToggled((prev) => {
      const next = new Set(prev);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  };

  const start = Math.min(range.rowStart, rows.length);
  const end = Math.min(range.rowEnd, rows.length);
  return (
    <div
      ref={portRef}
      role="tree"
      aria-label={t('document.results.ariaLabel', { command: result.command })}
      className="overflow-auto"
      style={{ maxHeight: PANEL_MAX_ROWS * rowHeight }}
    >
      <div style={{ height: rows.length * rowHeight }}>
        <div style={{ height: start * rowHeight }} />
        {rows.slice(start, end).map((row) => (
          <DocumentResultRow key={treeKey(row.docIndex, row.path)} row={row} height={rowHeight} onToggle={toggle} />
        ))}
      </div>
    </div>
  );
}

async function exportResult(result: DocumentCommandResult, name: string, t: T) {
  const unknown = t('export.unknownError');
  try {
    const path = await exportSaveFile(resultExportFile(result, name));
    if (!path) return;
    toast.success(t('document.results.saved', { path }), 8000, {
      label: t('export.showInFolder'),
      run: () => {
        exportReveal(path).catch((error: unknown) =>
          toast.error(t('export.openFolderFailed', { reason: invokeErrorMessage(error, unknown, t) })),
        );
      },
    });
  } catch (error) {
    toast.error(t('document.results.exportFailed', { reason: invokeErrorMessage(error, unknown, t) }));
  }
}

export function DocumentResultsView({ results, runText, isLoading, exportName, onJump }: DocumentResultsViewProps) {
  const { t } = useI18n();
  if (results.length === 0) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
        {isLoading ? t('document.results.running') : t('document.results.empty')}
      </div>
    );
  }
  return (
    <div className={`h-full overflow-y-auto p-3 space-y-3 ${isLoading ? 'opacity-60' : ''}`}>
      {results.map((result) => {
        const exportable = !result.error && (result.documents?.length ?? 0) + (result.value ? 1 : 0) > 0;
        const hasBody = Boolean(result.documents?.length || result.value);
        return (
          <section key={result.id} className="rounded-xl border border-border bg-card overflow-hidden">
            <header className="flex items-center gap-3 px-3 py-1.5 border-b border-border text-[0.6875rem]">
              <code className="min-w-0 flex-1 truncate font-mono text-data-sm text-foreground" title={result.command}>
                {result.command}
              </code>
              {!result.error && (
                <span className="shrink-0 text-muted-foreground">{resultSummary(result, t).join(' · ')}</span>
              )}
              {exportable && (
                <button
                  type="button"
                  onClick={() => void exportResult(result, exportName, t)}
                  title={t('document.results.exportTitle')}
                  className="pressable shrink-0 flex items-center gap-1 px-2 py-0.5 rounded-md bg-muted hover:bg-accent border border-border text-foreground"
                >
                  <Download className="w-3 h-3" />
                  {t('document.results.exportJson')}
                </button>
              )}
            </header>
            {result.error ? (
              <div className="p-3">
                <QueryErrorCard
                  onJump={onJump}
                  fallbackHeading={t('document.results.failed')}
                  result={{
                    id: result.id,
                    query: runText,
                    timestamp: result.timestamp,
                    executionTimeMs: result.executionTimeMs,
                    error: result.error,
                    errorInfo: result.errorInfo ?? undefined,
                  }}
                />
              </div>
            ) : hasBody ? (
              <ReadOnlyTree result={result} />
            ) : (
              <p className="px-3 py-2 text-xs text-muted-foreground">
                {result.documents ? t('document.results.noDocuments') : t('document.results.done')}
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}
