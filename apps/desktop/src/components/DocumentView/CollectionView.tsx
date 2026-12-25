import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence } from 'motion/react';
import { Loader2 } from 'lucide-react';
import {
  documentFilterText,
  documentsFind,
  documentsInsert,
  documentsSampleFields,
  documentValueParse,
} from '@db/core';
import { engineMeta } from '@db/database';
import type {
  CollectionSchema,
  DocumentPage,
  FieldSample,
  FilterClause,
  FindRequest,
  PendingModifications,
} from '@db/shared';
import type { ColumnDefinition, DatabaseDialect, TableSchema } from '../../types';
import type { InsertExtraField, InsertFieldState, InsertFormPreview } from '../../lib/insertRow';
import type { LoadedPage } from '../../lib/tablePaging';
import {
  advancedDraftOnEnable,
  collectionIndexesManageable,
  collectionWritable,
  copyQueryFilter,
  disableAdvanced,
  enableAdvanced,
  documentSelectionKey,
  findRequestFor,
  insertFieldFilter,
  latestRequest,
  pageErrorResult,
  readOnlyBadge,
  type AdvancedState,
} from '../../lib/document/collectionView';
import { findCommandText } from '../../lib/document/findCommand';
import {
  applyFieldExpansion,
  collectionTable,
  fieldExpansion,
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
  insertValueTypes,
  insertDocumentText,
  jsonEditorStart,
} from '../../lib/document/documentInsert';
import { saveDocument, type DocumentEditorRequest } from '../../lib/document/documentEditor';
import { documentId, formatShell, type ShellOptions } from '../../lib/document/docTree';
import {
  deleteStaged,
  documentCopyText,
  replacedEditsNotice,
  shownDocument,
  shownRowDocument,
  stageDocumentCell,
  stageDocumentDeletes,
  stageDocumentReplace,
} from '../../lib/document/documentPending';
import { documentExportTargetFor, writeClipboard, type DocumentExportTarget } from '../../lib/dataExport';
import { registerScope, type CommandScope } from '../../lib/commands/commandBus';
import { useMenuModalGate } from '../../lib/commands/useMenuModalGate';
import { invokeErrorMessage } from '../../lib/invokeError';
import { commandLabel } from '../../lib/commands/registry';
import { shortcutLabel } from '../../lib/commands/shortcutLabel';
import { toast } from '../../lib/toast';
import { QueryErrorCard } from '../SqlEditor/QueryErrorCard';
import { DataExportMenu } from '../DataExport/DataExportMenu';
import { TableDataGrid, type GridColumnAction } from '../TableView/TableDataGrid';
import { AdvancedFilterInput, CollectionToolbar, type DocumentViewMode } from './CollectionToolbar';
import { DocumentEditorDrawer } from './DocumentEditorDrawer';
import { DocumentJsonView } from './DocumentJsonView';
import { FieldsPanel } from './FieldsPanel';
import type { ShellInputHandle } from './ShellInput';
import { useI18n } from '../../i18n';

const SAMPLE_SIZE = 200;
const ADVANCED_OFF: AdvancedState = { enabled: false, draft: '', applied: '', revision: 0 };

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
  onImport: () => void;
  importBlockedReason: string | null;
  pendingModifications: PendingModifications;
  /** Changes this collection's staged edits; the update must not throw. */
  onStagePending: (update: (pending: PendingModifications) => PendingModifications) => void;
  /** Bumped after staged changes to this collection are applied, so the page loads again. */
  dataRevision: number;
}

interface Loaded {
  page: DocumentPage;
  request: FindRequest;
  /** The grid's filters, which `request` holds in another form. */
  filters: FilterClause[];
  revision: number;
}

// Rows keep `_id` as a DocValue; staged changes carry its editable text, which `rowKey` maps both to.
const pkText = (pk: unknown): string => documentCellCodec.rowKey?.(pk) ?? String(pk);

const noLookup = async () => ({ rows: [] as Record<string, unknown>[] });
const noOpenTable = () => {};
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
  onImport,
  importBlockedReason,
  pendingModifications,
  onStagePending,
  dataRevision,
}: CollectionViewProps) {
  const { t } = useI18n();
  const insertExtraFields = useMemo(() => ({ types: insertValueTypes(t) }), [t]);
  // Fields of every page loaded in this tab, so a column never disappears because the current page lacks it.
  const [seen, setSeen] = useState(NO_FIELDS_SEEN);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [sample, setSample] = useState<FieldSample | null>(null);
  const [viewMode, setViewMode] = useState<DocumentViewMode>('grid');
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const [advanced, setAdvanced] = useState(ADVANCED_OFF);
  // The filter bar's applied conditions. The grid remounts when Advanced switches, so it starts from these.
  const [barFilters, setBarFilters] = useState<FilterClause[]>([]);
  const [selected, setSelected] = useState<unknown[]>([]);
  const [editor, setEditor] = useState<DocumentEditorRequest | null>(null);
  // A save awaits the backend, and must see at once that its editor closed.
  const editorRef = useRef(editor);
  const showEditor = (next: DocumentEditorRequest | null) => {
    editorRef.current = next;
    setEditor(next);
  };
  // Fields shown as one column per nested field; staged edits are keyed by column name, so collapsing keeps them.
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [activeColumn, setActiveColumn] = useState<string | null>(null);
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
    () => collectionTable(collection, seen, documents ?? [], sample, expanded),
    [collection, seen, documents, sample, expanded],
  );
  // Filters and the shell offer every top-level field and every expanded one; Insert describes whole documents.
  const topNames = useMemo(() => new Set(built.topColumns.map((column) => column.name)), [built.topColumns]);
  const fieldTable = useMemo(() => {
    const columns = [...built.topColumns, ...built.table.columns.filter((column) => !topNames.has(column.name))];
    return { ...built.table, columns };
  }, [built.table, built.topColumns, topNames]);
  const total = loaded?.page.total ?? undefined;
  // The page's own count also covers an Advanced filter, which the grid knows nothing about.
  const table = useMemo(() => {
    const estimate = advanced.enabled ? -1 : (collection.documentCount ?? -1);
    return { ...built.table, rowCount: total ?? estimate };
  }, [built.table, total, advanced.enabled, collection.documentCount]);
  const loadedPage = useMemo<LoadedPage | undefined>(() => {
    if (!loaded || loaded.page.error) return undefined;
    const { page, request, filters, revision } = loaded;
    return { limit: request.limit, offset: request.skip, filters, rowCount: page.documents.length, revision };
  }, [loaded]);
  const fields = useMemo(() => filterColumns(fieldTable, sample), [fieldTable, sample]);
  const shellFields = useMemo(
    () => Object.entries(filterTypes(fieldTable, sample, seen)).map(([path, types]) => ({ path, types })),
    [fieldTable, sample, seen],
  );
  const insertTable = useMemo(
    () => documentInsertTable({ ...built.table, columns: built.topColumns }, t),
    [built.table, built.topColumns, t],
  );
  const insertFields = useMemo(() => documentInsertFields(insertTable.columns), [insertTable]);
  const latest = useRef({ table: fieldTable, sample, seen, advanced });
  latest.current = { table: fieldTable, sample, seen, advanced };

  // The latest find asked for, which `loaded` holds only once it is answered.
  const lastFind = useRef<Pick<Loaded, 'request' | 'filters'> | null>(null);
  const reloads = useRef(0);

  const runFind = useCallback(async (request: FindRequest, filters: FilterClause[]) => {
    const id = ++requestRef.current;
    lastFind.current = { request, filters };
    setLoading(true);
    const page = await documentsFind(request).catch(
      (err: unknown): DocumentPage => ({
        documents: [],
        executionTimeMs: 0,
        error: invokeErrorMessage(err, t('document.view.loadFailed'), t),
      }),
    );
    // A slower earlier request must not overwrite the page the user asked for last.
    if (id !== requestRef.current) return;
    setLoaded({ page, request, filters, revision: reloads.current });
    setSeen((prev) => mergeSeenFields(prev, page.documents));
    setLoading(false);
  }, [t]);

  const loadRows = useCallback(
    (limit: number, skip: number, filters: FilterClause[]) => {
      const { table: current, sample: sampled, seen: fieldsSeen, advanced: adv } = latest.current;
      const request = findRequestFor(
        collection,
        { connectionId, limit, skip, filters, filterTypes: filterTypes(current, sampled, fieldsSeen) },
        { enabled: adv.enabled, text: adv.applied },
      );
      if (!adv.enabled) setBarFilters(filters);
      return runFind(request, filters);
    },
    [collection, connectionId, runFind],
  );

  const reload = useCallback(() => {
    if (!lastFind.current) return;
    reloads.current += 1;
    void runFind(lastFind.current.request, lastFind.current.filters);
  }, [runFind]);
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
    if (!row) return;
    let notice: string | null;
    try {
      // Run once here so a refused edit (inside a field that is not an object) is reported and nothing is staged.
      const next = stageDocumentCell(pendingModifications, row, column, oldValue, newValue);
      // The field's editor opened on the loaded value, so the edits it replaced were not on screen.
      notice = replacedEditsNotice(pendingModifications, next, column, t);
    } catch (err) {
      if (err instanceof DocEditError) {
        toast.error(err.text(t));
        return;
      }
      throw err;
    }
    onStagePending((pending) => stageDocumentCell(pending, row, column, oldValue, newValue));
    if (notice) toast.error(notice);
  };

  // The grid stays mounted under the JSON view and keeps its last active column, which is not on screen there.
  const expansion = viewMode === 'grid' ? fieldExpansion(expanded, activeColumn, built.expandable, topNames) : null;
  const toggleField = () => {
    if (expansion) setExpanded((prev) => applyFieldExpansion(prev, expansion));
  };

  const columnActions = (column: ColumnDefinition): GridColumnAction[] => {
    const first = fieldExpansion(expanded, column.name, built.expandable, topNames);
    // A field inside an expanded one that can expand itself also offers collapsing its parent.
    const parent = first?.kind === 'expand' ? fieldExpansion(expanded, column.name, new Set(), topNames) : null;
    return [first, parent]
      .filter((action) => action !== null)
      .map((action, i) => ({
        id: `${action.kind}-field`,
        label:
          action.kind === 'expand'
            ? t('document.view.expandField')
            : t('document.view.collapseField', { field: action.field }),
        hint: i === 0 ? shortcutLabel('view.toggleFieldExpansion') : undefined,
        onSelect: () => setExpanded((prev) => applyFieldExpansion(prev, action)),
      }));
  };

  const stageDeletes = (pks: unknown[]) => {
    const keys = new Set(pks.map(pkText));
    const rows = built.rows.filter((row) => keys.has(pkText(row._id)));
    if (rows.length > 0) onStagePending((pending) => stageDocumentDeletes(pending, rows));
  };

  const applyAdvanced = () =>
    setAdvanced((prev) => ({ ...prev, applied: prev.draft, revision: prev.revision + 1 }));

  // Read through `latest` so a toggle or copy awaiting the backend uses the types of the current page.
  const barShell = (options?: ShellOptions) => async (filters: FilterClause[]) => {
    const { table: current, sample: sampled, seen: fieldsSeen } = latest.current;
    const text = await documentFilterText(filters, filterTypes(current, sampled, fieldsSeen));
    return formatShell(await documentValueParse(text), options);
  };

  const prefillRequests = useRef(latestRequest()).current;
  const toggleAdvanced = async () => {
    const request = prefillRequests.next();
    if (advanced.enabled) {
      setAdvanced(disableAdvanced);
      return;
    }
    let draft = '';
    try {
      draft = await advancedDraftOnEnable(advanced.draft, barFilters, barShell());
    } catch (err) {
      toast.error(invokeErrorMessage(err, t('document.view.carryFailed'), t));
    }
    if (prefillRequests.isLatest(request)) setAdvanced((prev) => enableAdvanced(prev, draft));
  };

  const copyQuery = async () => {
    const { advanced: adv } = latest.current;
    let filter: string;
    try {
      filter = await copyQueryFilter(adv, barFilters, barShell({ forPaste: true }), async (draft) =>
        formatShell(await documentValueParse(draft), { forPaste: true }),
      );
    } catch (err) {
      toast.error(invokeErrorMessage(err, t('document.view.copyQueryFailed'), t));
      return;
    }
    writeClipboard(findCommandText(collection.name, filter))
      .then(() => toast(t('document.view.copiedQuery')))
      .catch(() => toast.error(t('ui.copy.failed')));
  };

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
      return { error: invokeErrorMessage(err, t('document.view.insertFailed'), t) };
    }
    toast.success(t('document.view.inserted'));
    onSchemaChanged();
    reload();
    return {};
  };

  // The row's own document, not its cells: row keys are not in document order.
  const cloneRowFields = (row: Record<string, unknown>) =>
    cloneInsertFields(insertTable.columns, shownRowDocument(row, pendingModifications));

  const openEdit = () => {
    if (!writable || selected.length !== 1 || editorRef.current) return;
    const key = pkText(selected[0]);
    const doc = loaded?.page.documents.find((candidate) => documentSelectionKey(candidate) === key);
    const id = doc && documentId(doc);
    if (!doc || !id) return;
    showEditor({
      mode: 'edit',
      document: shownDocument(doc, pendingModifications),
      readOnly: deleteStaged(doc, pendingModifications),
    });
  };

  const openInsertJson = async (form?: InsertFormPreview, cloneOf?: Record<string, unknown>) => {
    if (!writable) return;
    const start = await jsonEditorStart(
      form ? { ...form, cloneOf: cloneOf ? shownRowDocument(cloneOf, pendingModifications) : null } : null,
      documentValueParse,
      t,
    );
    // An editor opened while the form was read may already hold edits.
    if (editorRef.current) return;
    if (start.warning) toast.error(start.warning);
    showEditor({ mode: 'insert', text: start.text });
  };

  const saveEditor = async (text: string): Promise<string | null> => {
    if (!editor) return null;
    try {
      return await saveDocument(editor, text, {
        current: () => editorRef.current,
        insert: insertDocument,
        stage: (original, edited) => {
          // Run once here so a refused edit (a changed _id) is reported and nothing is staged.
          stageDocumentReplace(pendingModifications, original, edited);
          onStagePending((pending) => stageDocumentReplace(pending, original, edited));
          toast.success(t('document.view.editStaged'));
        },
        close: () => showEditor(null),
      });
    } catch (err) {
      if (err instanceof DocEditError) return err.text(t);
      return invokeErrorMessage(err, t('document.view.saveFailed'), t);
    }
  };

  const copyDocument = (row: Record<string, unknown> | undefined) => {
    if (!row) return;
    writeClipboard(documentCopyText(rowDocument(row), pendingModifications))
      .then(() => toast(t('document.view.copiedDocument')))
      .catch(() => toast.error(t('ui.copy.failed')));
  };
  const rowMenuActions = (row: Record<string, unknown>): GridColumnAction[] => [
    {
      id: 'copy-document',
      label: commandLabel('edit.copyDocument', t),
      hint: shortcutLabel('edit.copyDocument'),
      onSelect: () => copyDocument(row),
    },
  ];
  const copySelectedDocument = () => {
    if (selected.length === 1) copyDocument(rowFor(selected[0]));
  };

  const scopeId = useId();
  useMenuModalGate('collection-editor:' + scopeId, editor !== null);
  const scopeRef = useRef<CommandScope | null>(null);
  const openEditRef = useRef(openEdit);
  openEditRef.current = openEdit;
  const openInsertJsonRef = useRef(openInsertJson);
  openInsertJsonRef.current = openInsertJson;
  const copySelectedRef = useRef(copySelectedDocument);
  copySelectedRef.current = copySelectedDocument;
  const copyQueryRef = useRef(copyQuery);
  copyQueryRef.current = copyQuery;
  const toggleFieldRef = useRef(toggleField);
  toggleFieldRef.current = toggleField;
  const isFocusedPaneRef = useRef(isFocusedPane);
  isFocusedPaneRef.current = isFocusedPane;
  const readOnlyContext = { collectionReadOnly: !writable, collectionIndexesReadOnly: !indexesManageable };
  const readOnlyContextRef = useRef(readOnlyContext);
  readOnlyContextRef.current = readOnlyContext;

  useEffect(() => {
    const scope = registerScope('collection:' + scopeId, {
      'edit.editDocument': () => openEditRef.current(),
      'edit.insertDocumentJson': () => void openInsertJsonRef.current(),
      'edit.copyDocument': () => copySelectedRef.current(),
      'edit.copyQuery': () => void copyQueryRef.current(),
      'view.toggleFieldExpansion': () => toggleFieldRef.current(),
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

  const fieldExpandable = expansion !== null;
  useEffect(() => {
    scopeRef.current?.setContext({ fieldExpandable });
  }, [fieldExpandable]);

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
        <Loader2 className="w-4 h-4 animate-spin" /> {t('document.view.loading')}
      </div>
    );
  }

  return (
    <div
      className="flex h-full min-h-0 min-w-0 bg-background overflow-hidden"
      data-import-target={collection.id}
    >
      <div className="flex flex-col flex-1 min-w-0 min-h-0">
        <TableDataGrid
          key={advanced.enabled ? `advanced:${advanced.revision}` : 'grid'}
          registerMenuScope
          isFocusedPane={isFocusedPane}
          table={table}
          rows={built.rows}
          dialect={dialect}
          cellCodec={documentCellCodec}
          nestedColumns={built.nested}
          isLoading={loading}
          loadedPage={loadedPage}
          matchCount={total}
          pendingModifications={pendingModifications}
          tables={[]}
          onLoadRows={loadRows}
          onUpdateCell={stageCell}
          onDeleteSelectedRows={stageDeletes}
          onInsertRow={insertDocument}
          onImport={onImport}
          importBlockedReason={importBlockedReason}
          insertTable={insertTable}
          insertRequested={insertRequested}
          onInsertRequestHandled={onInsertRequestHandled}
          insertStatementFor={insertStatementFor}
          paradigm="document"
          insertStatementLabel={t('document.view.preview')}
          insertExtraFields={insertExtraFields}
          insertInitialFields={insertFields}
          cloneRowFields={cloneRowFields}
          onInsertAsJson={(form, cloneOf) => void openInsertJson(form, cloneOf)}
          onSelectionChange={setSelected}
          columnActions={columnActions}
          rowMenuActions={rowMenuActions}
          onActiveColumnChange={setActiveColumn}
          onLookup={noLookup}
          onOpenTable={noOpenTable}
          readOnly={!writable}
          readOnlyReason={readOnlyBadge(collection, t) ?? undefined}
          filterColumns={fields}
          filterDraftRequest={filterDraftRequest}
          filterErrorHint={t('document.view.orHint')}
          initialFilters={barFilters}
          onFind={advanced.enabled ? focusAdvanced : undefined}
          exportMenu={<DataExportMenu documentTarget={exportTarget} exportTriggerRef={exportTriggerRef} />}
          exportTriggerRef={exportTriggerRef}
          body={body}
          filterBar={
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
              onToggleAdvanced={() => void toggleAdvanced()}
              onCopyQuery={() => void copyQuery()}
              readOnlyLabel={readOnlyBadge(collection, t)}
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
        pathExpressions={(path, container) =>
          engineMeta(dialect)?.pathExpressions({ column: '', path, container, jsonColumn: true }) ?? []
        }
        onClose={() => showEditor(null)}
      />
    </div>
  );
}
