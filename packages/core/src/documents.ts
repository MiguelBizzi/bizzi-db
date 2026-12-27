import { invoke } from '@tauri-apps/api/core';
import type {
  CollectionValidator,
  DocValue,
  DocumentCommandResult,
  DocumentExportRequest,
  DocumentOp,
  DocumentOpResult,
  DocumentPage,
  DocumentProblem,
  FieldSample,
  FilterClause,
  FindRequest,
  IndexDraft,
  Namespace,
  SqlRange,
} from '@db/shared';

export function documentsFind(input: FindRequest): Promise<DocumentPage> {
  return invoke('documents_find', { input });
}

export function documentsSampleFields(connectionId: string, ns: Namespace, size: number): Promise<FieldSample> {
  return invoke('documents_sample_fields', { connectionId, ns, size });
}

export function documentsRun(
  connectionId: string,
  database: string,
  text: string,
  pageSize: number,
  recordHistory: boolean,
): Promise<DocumentCommandResult[]> {
  return invoke('documents_run', { connectionId, database, text, pageSize, recordHistory });
}

/** Resolves to the inserted `_id`. */
export function documentsInsert(connectionId: string, ns: Namespace, document: string): Promise<DocValue> {
  return invoke('documents_insert', { connectionId, ns, document });
}

export function documentsReplace(
  connectionId: string,
  ns: Namespace,
  original: string,
  replacement: string,
): Promise<void> {
  return invoke('documents_replace', { connectionId, ns, original, replacement });
}

/** Runs the ops in order and stops after the first failure; one result per op attempted. */
export function documentsApply(connectionId: string, ns: Namespace, ops: DocumentOp[]): Promise<DocumentOpResult[]> {
  return invoke('documents_apply', { connectionId, ns, ops });
}

/** Whether each text can be inserted as a document: one problem or `null` each, in order. */
export function documentsCheck(documents: string[]): Promise<(DocumentProblem | null)[]> {
  return invoke('documents_check', { documents });
}

/** Rejects with the parse error message. */
export function documentValueParse(text: string): Promise<DocValue> {
  return invoke('document_value_parse', { text });
}

/** Resolves to the filter-bar clauses as one editable MongoDB filter, `{}` when none apply. */
export function documentFilterText(
  filters: Pick<FilterClause, 'column' | 'operator' | 'value'>[],
  filterTypes: Record<string, string[]>,
): Promise<string> {
  return invoke('document_filter_text', { filters, filterTypes });
}

/** Resolves to the number of deleted documents. */
export function documentsDelete(connectionId: string, ns: Namespace, ids: string[]): Promise<number> {
  return invoke('documents_delete', { connectionId, ns, ids });
}

/** Resolves to the saved path, or `null` when the user cancels the save dialog. */
export function documentsExport(input: DocumentExportRequest): Promise<string | null> {
  return invoke('documents_export', { input });
}

export function documentStatementRanges(connectionId: string, text: string): Promise<SqlRange[]> {
  return invoke('document_statement_ranges', { connectionId, text });
}

export function collectionCreate(
  connectionId: string,
  ns: Namespace,
  validator?: CollectionValidator | null,
): Promise<void> {
  return invoke('collection_create', { connectionId, ns, validator: validator ?? null });
}

/** `null` removes the validator. */
export function collectionSetValidator(
  connectionId: string,
  ns: Namespace,
  validator: CollectionValidator | null,
): Promise<void> {
  return invoke('collection_set_validator', { connectionId, ns, validator });
}

export function collectionDrop(connectionId: string, ns: Namespace): Promise<void> {
  return invoke('collection_drop', { connectionId, ns });
}

/** Resolves to the created index name. */
export function collectionIndexCreate(connectionId: string, ns: Namespace, draft: IndexDraft): Promise<string> {
  return invoke('collection_index_create', { connectionId, ns, draft });
}

export function collectionIndexDrop(connectionId: string, ns: Namespace, name: string): Promise<void> {
  return invoke('collection_index_drop', { connectionId, ns, name });
}
