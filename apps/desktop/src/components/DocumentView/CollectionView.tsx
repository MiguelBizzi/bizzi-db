import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence } from 'motion/react';
import { Loader2 } from 'lucide-react';
import { documentsFind, documentsInsert, documentsReplace, documentsSampleFields } from '@db/core';
import type {
  CollectionSchema,
  DocValue,
  DocumentPage,
  FieldSample,
  FilterClause,
  FindRequest,
  PendingModifications,
  TableSchema,
} from '@db/shared';
import type { DatabaseDialect } from '../../types';
import {
  collectionIndexesManageable,
  collectionWritable,
  documentSelectionKey,
  findRequestFor,
  insertFieldFilter,
  pageErrorResult,
  readOnlyBadge,
} from '../../lib/document/collectionView';
import { collectionTable, filterColumns, filterTypes } from '../../lib/document/collectionTable';
import { documentCellCodec } from '../../lib/document/documentCellCodec';
import { newDocumentTemplate } from '../../lib/document/docEdit';
import { documentId, formatEditable } from '../../lib/document/docTree';
import { idFilter } from '../../lib/document/documentEdits';
import type { DocumentExportTarget } from '../../lib/dataExport';
import { registerScope, type CommandScope } from '../../lib/commands/commandBus';
import { useMenuModalGate } from '../../lib/commands/useMenuModalGate';
import { invokeErrorMessage } from '../../lib/invokeError';
import { toast } from '../../lib/toast';
import { QueryErrorCard } from '../SqlEditor/QueryErrorCard';
import { DataExportMenu } from '../DataExport/DataExportMenu';
import { TableDataGrid } from '../TableView/TableDataGrid';
import { AdvancedFilterInput, CollectionToolbar, type DocumentViewMode } from './CollectionToolbar';
import { DocumentEditorDrawer, type DocumentEditorRequest } from './DocumentEditorDrawer';
import { DocumentJsonView } from './DocumentJsonView';
import { FieldsPanel } from './FieldsPanel';
import type { ShellInputHandle } from './ShellInput';

const SAMPLE_SIZE = 200;

interface CollectionViewProps {
  connectionId: string;
  dialect: DatabaseDialect;
  collection: CollectionSchema;
  isFocusedPane: boolean;
  /** Called after the view changes the collection's document count. */
  onSchemaChanged: () => void;
  /** The sidebar's Insert Document… opened this tab; the view opens the insert drawer once. */
  insertRequested?: boolean;
  onInsertRequestHandled?: () => void;
  pendingModifications: PendingModifications;
  /** `primaryKeyValue` is the document's `_id` as editable text. */
  onUpdateCell: (primaryKeyValue: string, columnName: string, oldValue: unknown, newValue: unknown) => void;
  onDeleteRows: (table: TableSchema, primaryKeyValues: string[], rows: Record<string, unknown>[]) => void;
}

interface EditorState extends DocumentEditorRequest {
  /** Edit mode only: the stored document's text, sent as the replace guard. */
  original?: string;
  id?: DocValue;
}

interface Loaded {
  page: DocumentPage;
  request: FindRequest;
}

// Rows keep `_id` as a DocValue; staged changes carry its editable text, which `rowKey` maps both to.
const pkText = (pk: unknown): string => documentCellCodec.rowKey?.(pk) ?? String(pk);

const noLookup = async () => ({ rows: [] as Record<string, unknown>[] });
const noOpenTable = () => {};
const noSqlInsert = async () => ({ error: 'Documents are inserted with the document editor.' });

export function CollectionView({
  connectionId,
  dialect,
  collection,
  isFocusedPane,
  onSchemaChanged,
  insertRequested,
  onInsertRequestHandled,
  pendingModifications,
  onUpdateCell,
  onDeleteRows,
}: CollectionViewProps) {
  // Every page loaded in this tab, so a column never disappears because the current page lacks it.
  const [pages, setPages] = useState<DocValue[][]>([]);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [sample, setSample] = useState<FieldSample | null>(null);
  const [viewMode, setViewMode] = useState<DocumentViewMode>('grid');
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const [advanced, setAdvanced] = useState({ enabled: false, draft: '', applied: '', revision: 0 });
  const [selected, setSelected] = useState<unknown[]>([]);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const advancedRef = useRef<ShellInputHandle>(null);
  const requestRef = useRef(0);
  const exportTriggerRef = useRef<(() => void) | null>(null);
  const ns = useMemo(
    () => ({ database: collection.database, collection: collection.name }),
    [collection.database, collection.name],
  );
  const writable = collectionWritable(collection);
  const indexesManageable = collectionIndexesManageable(collection);

  useEffect(() => {
    let cancelled = false;
    setSample(null);
    documentsSampleFields(connectionId, ns, SAMPLE_SIZE).then(
      (next) => !cancelled && setSample(next),
      () => {
        // Without a sample the filter bar offers the fields of the loaded pages only.
      },
    );
    return () => {
      cancelled = true;
    };
  }, [connectionId, ns]);

  const built = useMemo(() => collectionTable(collection, pages, sample), [collection, pages, sample]);
  const total = loaded?.page.total ?? undefined;
  // The page's own count also covers an Advanced filter, which the grid knows nothing about.
  const table = useMemo(
    () => (total == null ? built.table : { ...built.table, rowCount: total }),
    [built.table, total],
  );
  const fields = useMemo(() => filterColumns(built.table, sample), [built.table, sample]);
  const latest = useRef({ table: built.table, sample, pages, advanced });
  latest.current = { table: built.table, sample, pages, advanced };

  const runFind = useCallback(async (request: FindRequest) => {
    const id = ++requestRef.current;
    setLoading(true);
    const page = await documentsFind(request).catch(
      (err: unknown): DocumentPage => ({
        documents: [],
        executionTimeMs: 0,
        error: invokeErrorMessage(err, 'Could not load documents'),
      }),
    );
    // A slower earlier request must not overwrite the page the user asked for last.
    if (id !== requestRef.current) return;
    setLoaded({ page, request });
    setPages((prev) => [...prev, page.documents]);
    setLoading(false);
  }, []);

  const loadRows = useCallback(
    (limit: number, skip: number, filters: FilterClause[]) => {
      const { table: current, sample: sampled, pages: seen, advanced: adv } = latest.current;
      const request = findRequestFor(
        collection,
        { connectionId, limit, skip, filters, filterTypes: filterTypes(current, sampled, seen) },
        { enabled: adv.enabled, text: adv.applied },
      );
      return runFind(request);
    },
    [collection, connectionId, runFind],
  );

  const lastRequest = loaded?.request;
  const reload = useCallback(() => {
    if (lastRequest) void runFind(lastRequest);
  }, [lastRequest, runFind]);

  const applyAdvanced = () =>
    setAdvanced((prev) => ({ ...prev, applied: prev.draft, revision: prev.revision + 1 }));

  const toggleAdvanced = () =>
    setAdvanced((prev) => ({ ...prev, enabled: !prev.enabled, applied: prev.draft, revision: prev.revision + 1 }));

  useEffect(() => {
    if (advanced.enabled) advancedRef.current?.focus();
  }, [advanced.enabled]);

  const pickPath = (path: string) => {
    if (advanced.enabled) {
      const { text, caret } = insertFieldFilter(advanced.draft, path);
      advancedRef.current?.setText(text, caret);
      return;
    }
    void navigator.clipboard
      .writeText(path)
      .then(() => toast(`Copied ${path}`))
      .catch(() => toast.error('Could not copy to clipboard'));
  };

  const openInsert = useCallback(() => {
    if (writable) setEditor({ mode: 'insert', text: newDocumentTemplate(), revision: 0 });
  }, [writable]);

  useEffect(() => {
    if (!insertRequested) return;
    openInsert();
    onInsertRequestHandled?.();
    // Only a new request matters; the handlers are allowed to change identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insertRequested]);

  const openEdit = () => {
    if (!writable || selected.length !== 1) return;
    const key = pkText(selected[0]);
    const doc = loaded?.page.documents.find((candidate) => documentSelectionKey(candidate) === key);
    if (!doc) return;
    const text = formatEditable(doc);
    setEditor({ mode: 'edit', text, revision: 0, original: text, id: documentId(doc) });
  };

  const saveEditor = async (text: string): Promise<string | null> => {
    if (!editor) return null;
    try {
      if (editor.mode === 'edit') {
        await documentsReplace(connectionId, ns, editor.original ?? '', text);
        toast.success('Document saved');
      } else {
        await documentsInsert(connectionId, ns, text);
        toast.success('Document inserted');
        onSchemaChanged();
      }
      setEditor(null);
      reload();
      return null;
    } catch (err) {
      return invokeErrorMessage(err, 'Could not save the document');
    }
  };

  const reloadEditor = async () => {
    const id = editor?.id;
    if (!id) return;
    try {
      const found = await documentsFind({
        connectionId,
        ns,
        filter: idFilter(id),
        projection: '',
        sort: '',
        limit: 1,
        skip: 0,
      });
      const doc = found.documents[0];
      if (found.error || !doc) {
        toast.error(found.error ?? 'The document no longer exists.');
        return;
      }
      const text = formatEditable(doc);
      setEditor((prev) => prev && { ...prev, text, original: text, revision: prev.revision + 1 });
      reload();
    } catch (err) {
      toast.error(invokeErrorMessage(err, 'Could not reload the document'));
    }
  };

  const scopeId = useId();
  useMenuModalGate('collection-editor:' + scopeId, editor !== null);
  const scopeRef = useRef<CommandScope | null>(null);
  const openEditRef = useRef(openEdit);
  openEditRef.current = openEdit;
  const isFocusedPaneRef = useRef(isFocusedPane);
  isFocusedPaneRef.current = isFocusedPane;
  const readOnlyContext = { collectionReadOnly: !writable, collectionIndexesReadOnly: !indexesManageable };
  const readOnlyContextRef = useRef(readOnlyContext);
  readOnlyContextRef.current = readOnlyContext;

  useEffect(() => {
    const scope = registerScope('collection:' + scopeId, {
      'edit.editDocument': () => openEditRef.current(),
    });
    // Only the focused pane's view is active, whatever order the panes mount in.
    scope.setActive(isFocusedPaneRef.current);
    scope.setContext(readOnlyContextRef.current);
    if (isFocusedPaneRef.current) scope.claim();
    scopeRef.current = scope;
    return () => {
      scopeRef.current = null;
      scope.dispose();
    };
  }, [scopeId]);

  useEffect(() => {
    const scope = scopeRef.current;
    if (!scope) return;
    scope.setActive(isFocusedPane);
    if (isFocusedPane) scope.claim();
  }, [isFocusedPane]);

  useEffect(() => {
    scopeRef.current?.setContext({ collectionReadOnly: !writable, collectionIndexesReadOnly: !indexesManageable });
  }, [writable, indexesManageable]);

  const exportTarget = useMemo<DocumentExportTarget | null>(
    () =>
      loaded ? { connectionId, collection, inputs: { filter: loaded.request.filter, projection: '', sort: '' } } : null,
    [connectionId, collection, loaded],
  );

  const errorResult = loaded
    ? pageErrorResult(loaded.page, { filter: loaded.request.filter, projection: '', sort: '' })
    : null;
  let body: ReactNode;
  if (errorResult) {
    body = (
      <div className="p-4 overflow-auto">
        <QueryErrorCard result={errorResult} />
      </div>
    );
  } else if (viewMode === 'json') {
    body = loaded ? (
      <DocumentJsonView documents={loaded.page.documents} />
    ) : (
      <div className="flex-1 flex items-center justify-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading documents…
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 min-w-0 bg-background overflow-hidden">
      <div className="flex flex-col flex-1 min-w-0 min-h-0">
        <TableDataGrid
          key={advanced.enabled ? `advanced:${advanced.revision}` : 'grid'}
          registerMenuScope
          isFocusedPane={isFocusedPane}
          table={table}
          rows={built.rows}
          dialect={dialect}
          cellCodec={documentCellCodec}
          isLoading={loading}
          matchCount={total}
          pendingModifications={pendingModifications}
          tables={[]}
          onLoadRows={loadRows}
          onUpdateCell={(pk, column, oldValue, newValue) => onUpdateCell(pkText(pk), column, oldValue, newValue)}
          onDeleteSelectedRows={(pks) => onDeleteRows(built.table, pks.map(pkText), built.rows)}
          onInsertRow={noSqlInsert}
          onInsertRequest={openInsert}
          onSelectionChange={setSelected}
          onLookup={noLookup}
          onOpenTable={noOpenTable}
          readOnly={!writable}
          readOnlyReason={readOnlyBadge(collection) ?? undefined}
          filterColumns={fields}
          filterBarHidden={advanced.enabled}
          exportMenu={<DataExportMenu documentTarget={exportTarget} exportTriggerRef={exportTriggerRef} />}
          exportTriggerRef={exportTriggerRef}
          body={body}
          toolbarLeading={
            advanced.enabled ? (
              <AdvancedFilterInput
                value={advanced.draft}
                onChange={(draft) => setAdvanced((prev) => ({ ...prev, draft }))}
                onApply={applyAdvanced}
                inputRef={advancedRef}
                loading={loading}
              />
            ) : undefined
          }
          toolbarTrailing={
            <CollectionToolbar
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              fieldsOpen={fieldsOpen}
              onToggleFields={() => setFieldsOpen((open) => !open)}
              advanced={advanced.enabled}
              onToggleAdvanced={toggleAdvanced}
              readOnlyLabel={readOnlyBadge(collection)}
            />
          }
        />
      </div>

      <AnimatePresence>
        {fieldsOpen && (
          <FieldsPanel
            key={collection.id}
            connectionId={connectionId}
            ns={ns}
            onPickPath={pickPath}
            onClose={() => setFieldsOpen(false)}
          />
        )}
      </AnimatePresence>

      <DocumentEditorDrawer
        request={editor}
        namespace={collection.id}
        onSave={saveEditor}
        onReload={reloadEditor}
        onClose={() => setEditor(null)}
      />
    </div>
  );
}
