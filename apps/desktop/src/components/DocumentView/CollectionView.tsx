import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence } from 'motion/react';
import { Loader2 } from 'lucide-react';
import { documentsFind, documentsInsert, documentsSampleFields, documentValueParse } from '@db/core';
import type {
  CollectionSchema,
  DocValue,
  DocumentPage,
  FieldSample,
  FilterClause,
  FindRequest,
  PendingModifications,
} from '@db/shared';
import type { DatabaseDialect, TableSchema } from '../../types';
import type { InsertExtraField, InsertFieldState } from '../../lib/insertRow';
import {
  collectionIndexesManageable,
  collectionWritable,
  documentSelectionKey,
  findRequestFor,
  insertFieldFilter,
  pageErrorResult,
  readOnlyBadge,
} from '../../lib/document/collectionView';
import {
  collectionTable,
  filterColumns,
  filterTypes,
  mergeSeenFields,
  NO_FIELDS_SEEN,
  rowDocument,
} from '../../lib/document/collectionTable';
import { documentCellCodec } from '../../lib/document/documentCellCodec';
import { DocEditError } from '../../lib/document/docEdit';
import {
  cloneInsertFields,
  documentInsertFields,
  documentInsertTable,
  INSERT_VALUE_TYPES,
  insertDocumentText,
} from '../../lib/document/documentInsert';
import { documentId, formatEditable } from '../../lib/document/docTree';
import { stageDocumentCell, stageDocumentDeletes, stageDocumentReplace } from '../../lib/document/documentPending';
import { applyCells } from '../../lib/document/documentPlan';
import { documentExportTargetFor, type DocumentExportTarget } from '../../lib/dataExport';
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
  /** The sidebar's Insert Document… opened this tab; the grid opens its insert drawer once. */
  insertRequested?: boolean;
  onInsertRequestHandled?: () => void;
  pendingModifications: PendingModifications;
  /** Changes this collection's staged edits; the update must not throw. */
  onStagePending: (update: (pending: PendingModifications) => PendingModifications) => void;
  /** Bumped after staged changes to this collection are applied, so the page loads again. */
  dataRevision: number;
}

interface EditorState extends DocumentEditorRequest {
  /** The document the editor opened on, staged edits included. */
  shown: DocValue;
}

interface Loaded {
  page: DocumentPage;
  request: FindRequest;
}

// Rows keep `_id` as a DocValue; staged changes carry its editable text, which `rowKey` maps both to.
const pkText = (pk: unknown): string => documentCellCodec.rowKey?.(pk) ?? String(pk);

const noLookup = async () => ({ rows: [] as Record<string, unknown>[] });
const noOpenTable = () => {};
const insertExtraFields = { types: INSERT_VALUE_TYPES };
const insertStatementFor = (table: TableSchema, fields: Record<string, InsertFieldState>, extra: InsertExtraField[]) =>
  insertDocumentText(table.columns, fields, extra);

export function CollectionView({
  connectionId,
  dialect,
  collection,
  isFocusedPane,
  onSchemaChanged,
  insertRequested,
  onInsertRequestHandled,
  pendingModifications,
  onStagePending,
  dataRevision,
}: CollectionViewProps) {
  // Fields of every page loaded in this tab, so a column never disappears because the current page lacks it.
  const [seen, setSeen] = useState(NO_FIELDS_SEEN);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [sample, setSample] = useState<FieldSample | null>(null);
  const [viewMode, setViewMode] = useState<DocumentViewMode>('grid');
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const [advanced, setAdvanced] = useState({ enabled: false, draft: '', applied: '', revision: 0 });
  const [selected, setSelected] = useState<unknown[]>([]);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const advancedRef = useRef<ShellInputHandle>(null);
  const [filterDraftRequest, setFilterDraftRequest] = useState<{ column: string; revision: number }>();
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

  const documents = loaded?.page.documents;
  const built = useMemo(
    () => collectionTable(collection, seen, documents ?? [], sample),
    [collection, seen, documents, sample],
  );
  const total = loaded?.page.total ?? undefined;
  // The page's own count also covers an Advanced filter, which the grid knows nothing about.
  const table = useMemo(
    () => (total == null ? built.table : { ...built.table, rowCount: total }),
    [built.table, total],
  );
  const fields = useMemo(() => filterColumns(built.table, sample), [built.table, sample]);
  const shellFields = useMemo(
    () => Object.entries(filterTypes(built.table, sample, seen)).map(([path, types]) => ({ path, types })),
    [built.table, sample, seen],
  );
  const insertTable = useMemo(() => documentInsertTable(built.table), [built.table]);
  const insertFields = useMemo(() => documentInsertFields(insertTable.columns), [insertTable]);
  const latest = useRef({ table: built.table, sample, seen, advanced });
  latest.current = { table: built.table, sample, seen, advanced };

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
    setSeen((prev) => mergeSeenFields(prev, page.documents));
    setLoading(false);
  }, []);

  const loadRows = useCallback(
    (limit: number, skip: number, filters: FilterClause[]) => {
      const { table: current, sample: sampled, seen: fieldsSeen, advanced: adv } = latest.current;
      const request = findRequestFor(
        collection,
        { connectionId, limit, skip, filters, filterTypes: filterTypes(current, sampled, fieldsSeen) },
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
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  const firstRevision = useRef(dataRevision);

  useEffect(() => {
    if (dataRevision !== firstRevision.current) reloadRef.current();
  }, [dataRevision]);

  const rowFor = (pk: unknown) => {
    const key = pkText(pk);
    return built.rows.find((row) => pkText(row._id) === key);
  };

  const stageCell = (pk: unknown, column: string, oldValue: unknown, newValue: unknown) => {
    const row = rowFor(pk);
    if (row) onStagePending((pending) => stageDocumentCell(pending, row, column, oldValue, newValue));
  };

  const stageDeletes = (pks: unknown[]) => {
    const keys = new Set(pks.map(pkText));
    const rows = built.rows.filter((row) => keys.has(pkText(row._id)));
    if (rows.length > 0) onStagePending((pending) => stageDocumentDeletes(pending, rows));
  };

  const applyAdvanced = () =>
    setAdvanced((prev) => ({ ...prev, applied: prev.draft, revision: prev.revision + 1 }));

  const toggleAdvanced = () =>
    setAdvanced((prev) => ({ ...prev, enabled: !prev.enabled, applied: prev.draft, revision: prev.revision + 1 }));

  const focusAdvanced = useCallback(() => advancedRef.current?.focus(), []);

  useEffect(() => {
    if (advanced.enabled) focusAdvanced();
  }, [advanced.enabled, focusAdvanced]);

  const pickPath = (path: string) => {
    if (advanced.enabled) {
      const { text, caret } = insertFieldFilter(advanced.draft, path);
      advancedRef.current?.setText(text, caret);
      return;
    }
    setFilterDraftRequest((prev) => ({ column: path, revision: (prev?.revision ?? 0) + 1 }));
  };

  const insertDocument = async (text: string): Promise<{ error?: string }> => {
    try {
      await documentsInsert(connectionId, ns, text);
    } catch (err) {
      return { error: invokeErrorMessage(err, 'Could not insert the document') };
    }
    toast.success('Document inserted');
    onSchemaChanged();
    reload();
    return {};
  };

  // The row's own document, not its cells: row keys are not in document order.
  const cloneRowFields = (row: Record<string, unknown>) => cloneInsertFields(insertTable.columns, rowDocument(row));

  const openEdit = () => {
    if (!writable || selected.length !== 1) return;
    const key = pkText(selected[0]);
    const doc = loaded?.page.documents.find((candidate) => documentSelectionKey(candidate) === key);
    const id = doc && documentId(doc);
    if (!doc || !id) return;
    const rowId = formatEditable(id);
    const cells = pendingModifications.updates.filter((u) => String(u.primaryKeyValue) === rowId);
    const shown = cells.length > 0 ? applyCells(pendingModifications.documentOriginals?.[rowId] ?? doc, cells) : doc;
    setEditor({ text: formatEditable(shown), shown });
  };

  const saveEditor = async (text: string): Promise<string | null> => {
    if (!editor) return null;
    try {
      const shown = editor.shown;
      const edited = await documentValueParse(text);
      // Run once here so a refused edit (a changed _id) is reported and nothing is staged.
      stageDocumentReplace(pendingModifications, shown, edited);
      onStagePending((pending) => stageDocumentReplace(pending, shown, edited));
      toast.success('Edit staged in Pending Changes');
      setEditor(null);
      return null;
    } catch (err) {
      if (err instanceof DocEditError) return err.message;
      return invokeErrorMessage(err, 'Could not save the document');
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
    () => (loaded ? documentExportTargetFor(connectionId, collection, loaded.request) : null),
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
          onUpdateCell={stageCell}
          onDeleteSelectedRows={stageDeletes}
          onInsertRow={insertDocument}
          insertTable={insertTable}
          insertRequested={insertRequested}
          onInsertRequestHandled={onInsertRequestHandled}
          insertStatementFor={insertStatementFor}
          paradigm="document"
          insertStatementLabel="Document preview"
          insertExtraFields={insertExtraFields}
          insertInitialFields={insertFields}
          cloneRowFields={cloneRowFields}
          onSelectionChange={setSelected}
          onLookup={noLookup}
          onOpenTable={noOpenTable}
          readOnly={!writable}
          readOnlyReason={readOnlyBadge(collection) ?? undefined}
          filterColumns={fields}
          filterBarHidden={advanced.enabled}
          filterDraftRequest={filterDraftRequest}
          onFind={advanced.enabled ? focusAdvanced : undefined}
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
                fields={shellFields}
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
        onClose={() => setEditor(null)}
      />
    </div>
  );
}
