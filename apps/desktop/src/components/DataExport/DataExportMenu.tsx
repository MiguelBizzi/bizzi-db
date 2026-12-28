import { useEffect, useRef, useState, type RefObject } from 'react';
import { AnimatePresence } from 'motion/react';
import { AnchoredMenu } from '../ui/AnchoredMenu';
import {
  Check,
  ChevronDown,
  Code,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
} from 'lucide-react';
import {
  copyCsvShortcut,
  DATA_EXPORT_FORMATS,
  DataExportFormat,
  DataExportInput,
  DOCUMENT_EXPORT_FORMATS,
  documentExportRequest,
  exportRefusal,
  type DocumentExportTarget,
  saveExport,
  formatExport,
  writeClipboard,
} from '../../lib/dataExport';
import { documentsExport, exportReveal } from '@db/core';
import type { DocumentExportFormat, ExtJsonMode } from '@db/shared';
import type { DatabaseDialect } from '../../types';
import { invokeErrorMessage } from '../../lib/invokeError';
import { dismissToast, toast } from '../../lib/toast';
import { useI18n, type T } from '../../i18n';
import { useWorkspaceCovered } from '../../lib/settings/workspaceCovered';

export const FORMAT_ICONS: Record<
  DataExportFormat,
  { icon: typeof FileSpreadsheet; className: string }
> = {
  csv: { icon: FileSpreadsheet, className: 'text-emerald-400' },
  json: { icon: FileText, className: 'text-primary' },
  markdown: { icon: FileText, className: 'text-muted-foreground' },
  sql: { icon: Code, className: 'text-amber-400' },
};

interface RowExportMenuProps {
  columns: string[];
  /** See `DataExportInput.columnNames`. */
  columnNames?: ReadonlyMap<string, string>;
  /** See `DataExportInput.binaryColumns`. */
  binaryColumns?: ReadonlySet<string>;
  rows: Record<string, unknown>[];
  tableName?: string;
  schema?: string;
  identityInsert?: boolean;
  dialect: DatabaseDialect;
  disabled?: boolean;
  disabledReason?: string;
  /**
   * Fetches every row when `rows` is only the loaded page. Leave unset to export
   * `rows` as given (a row selection, or data that is already complete).
   */
  loadAllRows?: () => Promise<Record<string, unknown>[]>;
  /**
   * Receives the Export menu's default action (download as CSV) while this menu is mounted, so
   * the menu bar's Export command runs the same export. It does nothing while the menu is idle.
   */
  exportTriggerRef?: RefObject<(() => void) | null>;
}

type OpenMenu = 'copy' | 'export' | null;

/** The all-rows fetch failed, as opposed to the clipboard or download. */
class LoadRowsError extends Error {
  constructor(cause: unknown) {
    super('Could not load all rows', { cause });
  }
}

interface DocumentExportMenuProps {
  /** `null` while no query has produced documents yet. */
  documentTarget: DocumentExportTarget | null;
  exportTriggerRef?: RefObject<(() => void) | null>;
}

/** A row export menu, or, given `documentTarget`, a menu that exports a collection query; the export is built in memory, then saved. */
export function DataExportMenu(props: RowExportMenuProps | DocumentExportMenuProps) {
  if ('documentTarget' in props) return <DocumentExportMenu {...props} />;
  return <RowExportMenu {...props} />;
}

function RowExportMenu({
  columns,
  columnNames,
  binaryColumns,
  rows,
  tableName,
  schema,
  identityInsert,
  dialect,
  disabled = false,
  disabledReason,
  loadAllRows,
  exportTriggerRef,
}: RowExportMenuProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState<OpenMenu>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<'copy' | 'export' | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const input: DataExportInput = { columns, columnNames, binaryColumns, rows, tableName, schema, identityInsert };
  const empty = columns.length === 0 || rows.length === 0;
  const idle = disabled || empty;
  const idleReason = disabled
    ? (disabledReason ?? t('export.unavailableRows'))
    : empty
      ? t('export.noRows')
      : undefined;
  const inputRef = useRef(input);
  inputRef.current = input;
  const loadAllRef = useRef(loadAllRows);
  loadAllRef.current = loadAllRows;
  const busyRef = useRef(false);

  useEffect(() => {
    if (idle) setOpen(null);
  }, [idle]);

  /** The rows to export: every row when a loader is set, else what the grid holds. */
  const resolveInput = async (): Promise<DataExportInput> => {
    const loadAll = loadAllRef.current;
    if (!loadAll) return inputRef.current;
    return { ...inputRef.current, rows: await loadAll() };
  };

  // Not awaiting anything before the clipboard write starts keeps it inside the
  // click that asked for it; the rows are handed over as a promise.
  const runExport = async (kind: 'copy' | 'export', format: DataExportFormat) => {
    if (busyRef.current) return false;
    // Checked before every row is fetched and a path is asked for.
    const refusal = exportRefusal(inputRef.current, format);
    if (refusal) {
      setOpen(null);
      toast.error(refusal.text(t));
      return false;
    }
    busyRef.current = true;
    setBusy(kind);
    setOpen(null);
    const progress = loadAllRef.current ? toast.loading(t('export.loadingRows')) : null;
    let loadFailed = false;
    const data = resolveInput().catch((error: unknown) => {
      loadFailed = true;
      throw error;
    });
    data.catch(() => {});
    try {
      if (kind === 'copy') {
        await writeClipboard(data.then((input) => formatExport(input, format, dialect)));
      } else {
        const rowsToSave = await data;
        const saving = toast.loading(t('export.choosePath'));
        let savedPath: string | null;
        try {
          savedPath = await saveExport(rowsToSave, format, dialect);
        } finally {
          dismissToast(saving);
        }
        if (savedPath) {
          const count = rowsToSave.rows.length;
          toast.success(t('export.savedRows', { count, amount: String(count), path: savedPath }), 8000, {
            label: t('export.showInFolder'),
            run: () => {
              exportReveal(savedPath).catch((error: unknown) =>
                toast.error(t('export.openFolderFailed', { reason: invokeErrorMessage(error, t('export.unknownError'), t) }))
              );
            },
          });
        }
      }
      return true;
    } catch (error) {
      const reason = invokeErrorMessage(error, t('export.unknownError'), t);
      if (loadFailed) toast.error(t('export.loadFailed', { reason }));
      else if (kind === 'copy') toast.error(t('export.copyFailed', { reason }));
      else toast.error(t('export.exportFailed', { reason }));
      return false;
    } finally {
      if (progress) dismissToast(progress);
      busyRef.current = false;
      setBusy(null);
    }
  };

  const handleCopy = async (format: DataExportFormat) => {
    if (!(await runExport('copy', format))) return;
    setCopied(true);
    const label = DATA_EXPORT_FORMATS.find((item) => item.id === format)?.label ?? format;
    toast(t('export.copiedAs', { format: label }));
    window.setTimeout(() => setCopied(false), 1600);
  };

  const handleExport = (format: DataExportFormat) => runExport('export', format);

  useEffect(() => {
    if (!exportTriggerRef) return;
    const trigger = () => {
      if (!idle) void handleExport('csv');
    };
    exportTriggerRef.current = trigger;
    return () => {
      if (exportTriggerRef.current === trigger) exportTriggerRef.current = null;
    };
  });

  const covered = useWorkspaceCovered();
  useEffect(() => {
    if (!open || covered) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(null);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, covered]);

  useEffect(() => {
    if (covered) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'c') return;
      if (event.shiftKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (window.getSelection()?.toString()) return;
      if (idle) return;
      event.preventDefault();
      void handleCopy('csv');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [idle, covered]);

  return (
    <div ref={rootRef} className="flex items-center gap-2">
      <FormatDropdown
        label={busy === 'copy' ? t('export.copying') : copied ? t('export.copied') : t('common.actions.copy')}
        icon={copied && !busy ? Check : Copy}
        iconClass={copied && !busy ? 'text-emerald-400' : undefined}
        title={idle ? idleReason : t('export.copyTitle', { shortcut: copyCsvShortcut() })}
        open={open === 'copy'}
        disabled={idle || busy !== null}
        onToggle={() => setOpen(open === 'copy' ? null : 'copy')}
        onSelect={handleCopy}
      />
      <FormatDropdown
        label={busy === 'export' ? t('export.exporting') : t('export.export')}
        icon={Download}
        title={idle ? idleReason : t('export.downloadTitle')}
        open={open === 'export'}
        disabled={idle || busy !== null}
        onToggle={() => setOpen(open === 'export' ? null : 'export')}
        onSelect={handleExport}
      />
    </div>
  );
}

const DOCUMENT_FORMAT_ICONS: Record<DocumentExportFormat, keyof typeof FORMAT_ICONS> = {
  jsonArray: 'json',
  ndjson: 'json',
  csv: 'csv',
};

function extJsonModes(t: T): { id: ExtJsonMode; label: string; title: string }[] {
  return [
    { id: 'relaxed', label: t('export.extJson.relaxed'), title: t('export.extJson.relaxedTitle') },
    { id: 'canonical', label: t('export.extJson.canonical'), title: t('export.extJson.canonicalTitle') },
  ];
}

function documentFormatLabel(item: (typeof DOCUMENT_EXPORT_FORMATS)[number], t: T): string {
  return item.id === 'jsonArray' ? t('export.jsonArray') : item.label;
}

function DocumentExportMenu({ documentTarget, exportTriggerRef }: DocumentExportMenuProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [format, setFormat] = useState<DocumentExportFormat>('jsonArray');
  const [mode, setMode] = useState<ExtJsonMode>('relaxed');
  const rootRef = useRef<HTMLDivElement>(null);
  const busyRef = useRef(false);
  const targetRef = useRef(documentTarget);
  targetRef.current = documentTarget;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const formatRef = useRef(format);
  formatRef.current = format;
  const idle = documentTarget === null;

  useEffect(() => {
    if (idle) setOpen(false);
  }, [idle]);

  const runExport = async (chosen: DocumentExportFormat) => {
    const target = targetRef.current;
    if (!target || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setOpen(false);
    setFormat(chosen);
    try {
      const savedPath = await documentsExport(documentExportRequest(target, chosen, modeRef.current));
      if (savedPath) {
        toast.success(t('export.savedCollection', { name: target.collection.name, path: savedPath }), 8000, {
          label: t('export.showInFolder'),
          run: () => {
            exportReveal(savedPath).catch((error: unknown) =>
              toast.error(t('export.openFolderFailed', { reason: invokeErrorMessage(error, t('export.unknownError'), t) }))
            );
          },
        });
      }
    } catch (error) {
      toast.error(t('export.exportCollectionFailed', { reason: invokeErrorMessage(error, t('export.unknownError'), t) }));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!exportTriggerRef) return;
    const trigger = () => void runExport(formatRef.current);
    exportTriggerRef.current = trigger;
    return () => {
      if (exportTriggerRef.current === trigger) exportTriggerRef.current = null;
    };
  });

  const covered = useWorkspaceCovered();
  useEffect(() => {
    if (!open || covered) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, covered]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        disabled={idle || busy}
        title={idle ? t('export.unavailableDocuments') : t('export.exportDocumentsTitle')}
        onClick={() => setOpen((value) => !value)}
        className="pressable flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-background border border-border hover:bg-accent text-foreground text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-background"
      >
        <Download className="w-3.5 h-3.5" />
        <span>{busy ? t('export.exporting') : t('export.export')}</span>
        <ChevronDown className="w-3 h-3 text-muted-foreground" />
      </button>
      <AnimatePresence>
        {open && (
          <AnchoredMenu align="right" className="mt-1 min-w-40 bg-popover border border-border rounded-xl shadow-2xl p-1.5 z-40 text-xs text-popover-foreground">
            <div role="radiogroup" aria-label={t('export.extJson.label')} className="flex items-center p-0.5 mb-1 rounded-lg bg-background border border-border">
              {extJsonModes(t).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="radio"
                  aria-checked={mode === item.id}
                  title={item.title}
                  onClick={() => setMode(item.id)}
                  className={`flex-1 px-2 py-0.5 rounded-md font-medium transition-colors ${
                    mode === item.id ? 'bg-primary/20 text-primary' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            {DOCUMENT_EXPORT_FORMATS.map((item) => {
              const { icon: FormatIcon, className } = FORMAT_ICONS[DOCUMENT_FORMAT_ICONS[item.id]];
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void runExport(item.id)}
                  className="w-full flex items-center justify-start gap-2 px-2.5 py-1.5 rounded-lg hover:bg-accent text-foreground font-label text-left"
                >
                  <FormatIcon className={`w-3.5 h-3.5 shrink-0 ${className}`} />
                  <span>{documentFormatLabel(item, t)}</span>
                </button>
              );
            })}
          </AnchoredMenu>
        )}
      </AnimatePresence>
    </div>
  );
}

function FormatDropdown({
  label,
  icon: Icon,
  iconClass,
  title,
  open,
  disabled,
  onToggle,
  onSelect,
}: {
  label: string;
  icon: typeof Copy;
  iconClass?: string;
  title?: string;
  open: boolean;
  disabled: boolean;
  onToggle: () => void;
  onSelect: (format: DataExportFormat) => void;
}) {
  return (
    <div className="relative">
      <button
        type="button"
        disabled={disabled}
        title={title}
        onClick={onToggle}
        className="pressable flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-background border border-border hover:bg-accent text-foreground text-xs font-medium transition-colors disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-background"
      >
        <Icon className={`w-3.5 h-3.5 ${iconClass ?? ''}`} />
        <span>{label}</span>
        <ChevronDown className="w-3 h-3 text-muted-foreground" />
      </button>
      <AnimatePresence>
      {open && (
        <AnchoredMenu align="right" className="mt-1 min-w-34 bg-popover border border-border rounded-xl shadow-2xl p-1.5 z-40 text-xs text-popover-foreground">
          {DATA_EXPORT_FORMATS.map((format) => {
            const { icon: FormatIcon, className } = FORMAT_ICONS[format.id];
            return (
              <button
                key={format.id}
                type="button"
                onClick={() => onSelect(format.id)}
                className="w-full flex items-center justify-start gap-2 px-2.5 py-1.5 rounded-lg hover:bg-accent text-foreground font-label text-left"
              >
                <FormatIcon className={`w-3.5 h-3.5 shrink-0 ${className}`} />
                <span>{format.label}</span>
              </button>
            );
          })}
        </AnchoredMenu>
      )}
      </AnimatePresence>
    </div>
  );
}
