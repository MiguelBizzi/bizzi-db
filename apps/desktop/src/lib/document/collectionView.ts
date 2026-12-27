import type {
  CollectionSchema,
  DocValue,
  DocumentPage,
  FilterClause,
  FindRequest,
  QueryExecutionResult,
} from '@db/shared';
import { tEn, type T } from '../../i18n';
import type { LoadedPage } from '../tablePaging';
import { documentId, formatEditable } from './docTree';

export const DEFAULT_DOCUMENT_PAGE_SIZE = 50;

/**
 * A view has no documents of its own, and a time-series collection refuses whole-document
 * replaces, so both are read-only here.
 */
export function collectionWritable(collection: Pick<CollectionSchema, 'kind'>): boolean {
  return collection.kind === 'collection';
}

export function readOnlyBadge(collection: Pick<CollectionSchema, 'kind'>, t: T = tEn): string | null {
  if (collection.kind === 'view') return t('document.readOnly.view');
  if (collection.kind === 'timeseries') return t('document.readOnly.timeSeries');
  return null;
}

/** Time-series collections take secondary indexes; a view has no indexes of its own. */
export function collectionIndexesManageable(collection: Pick<CollectionSchema, 'kind'>): boolean {
  return collection.kind !== 'view';
}

/** The filter with `"<path>": ` added and the caret where its value goes, just before the `}`. */
export function insertFieldFilter(filter: string, path: string): { text: string; caret: number } {
  const field = `${JSON.stringify(path)}: `;
  const trimmed = filter.trim();
  const body = trimmed.startsWith('{') && trimmed.endsWith('}') ? trimmed.slice(1, -1).trim() : '';
  const text = body ? `{ ${body.replace(/,\s*$/, '')}, ${field}}` : `{ ${field}}`;
  return { text, caret: text.length - 1 };
}

/**
 * The `_id` as editable text, which tells apart ids of different BSON types. `undefined` means the
 * document has no `_id` and cannot be edited, since edits address documents by id.
 */
export function documentSelectionKey(doc: DocValue): string | undefined {
  const id = documentId(doc);
  return id ? formatEditable(id) : undefined;
}

export interface FindInputs {
  filter: string;
  projection: string;
  sort: string;
}

/**
 * The page's error in the shape `QueryErrorCard` takes. The server does not say which input a
 * parse position refers to, so the excerpt is shown only when a single input has text.
 */
export function pageErrorResult(page: DocumentPage, inputs: FindInputs): QueryExecutionResult | null {
  if (!page.error) return null;
  const filled = [inputs.filter, inputs.projection, inputs.sort].filter((text) => text.trim() !== '');
  return {
    id: 'find',
    query: filled.length === 1 ? filled[0] : '',
    timestamp: '',
    executionTimeMs: page.executionTimeMs,
    error: page.error,
    errorInfo: page.errorInfo ?? undefined,
  };
}

export interface GridFindQuery {
  connectionId: string;
  limit: number;
  skip: number;
  filters: FilterClause[];
  /** `filterTypes` of the collection table: the BSON types each filtered field has held. */
  filterTypes: Record<string, string[]>;
}

/** The shell-syntax filter behind the Advanced switch; while enabled it is the only filter. */
export interface AdvancedFilter {
  enabled: boolean;
  text: string;
}

/**
 * Documents are always fetched whole: a projected page would make every save look like a
 * conflict, and sorting is the grid's own, page-local as in SQL.
 */
export function findRequestFor(
  collection: Pick<CollectionSchema, 'database' | 'name'>,
  query: GridFindQuery,
  advanced: AdvancedFilter,
): FindRequest {
  return {
    connectionId: query.connectionId,
    ns: { database: collection.database, collection: collection.name },
    filter: advanced.enabled ? advanced.text : '',
    projection: '',
    sort: '',
    limit: query.limit,
    skip: query.skip,
    filters: advanced.enabled ? [] : query.filters,
    filterTypes: advanced.enabled ? {} : query.filterTypes,
  };
}

export interface AdvancedState {
  enabled: boolean;
  draft: string;
  /** The text the loaded page was found with. */
  applied: string;
  /** Bumped on every switch and Find, which remounts the grid on its first page. */
  revision: number;
}

/** The filter bar's conditions as shell text; empty when none apply. */
export async function filterBarShell(
  filters: FilterClause[],
  toShell: (filters: FilterClause[]) => Promise<string>,
): Promise<string> {
  if (filters.length === 0) return '';
  const text = await toShell(filters);
  return text.trim() === '{}' ? '' : text;
}

/**
 * What the Advanced input starts with: the user's own draft, else the filter bar's conditions,
 * so switching keeps the same documents. Rejects when the conditions cannot be converted.
 */
export async function advancedDraftOnEnable(
  draft: string,
  filters: FilterClause[],
  toShell: (filters: FilterClause[]) => Promise<string>,
): Promise<string> {
  if (draft.trim()) return draft;
  return filterBarShell(filters, toShell);
}

/**
 * The filter Copy Query puts in its `find`: the Advanced draft or the filter bar, rewritten by the
 * `toPaste` functions into text mongosh reads. A draft that does not parse is copied as typed.
 */
export async function copyQueryFilter(
  advanced: Pick<AdvancedState, 'enabled' | 'draft'>,
  filters: FilterClause[],
  barToPaste: (filters: FilterClause[]) => Promise<string>,
  draftToPaste: (draft: string) => Promise<string>,
): Promise<string> {
  if (!advanced.enabled) return filterBarShell(filters, barToPaste);
  if (!advanced.draft.trim()) return '';
  return draftToPaste(advanced.draft).catch(() => advanced.draft);
}

/** Numbers async requests so a late answer to an older one can be ignored. */
export function latestRequest(): { next(): number; isLatest(request: number): boolean } {
  let latest = 0;
  return {
    next: () => ++latest,
    isLatest: (request) => request === latest,
  };
}

export function enableAdvanced(prev: AdvancedState, draft: string): AdvancedState {
  if (prev.enabled) return prev;
  return { enabled: true, draft, applied: draft, revision: prev.revision + 1 };
}

export function disableAdvanced(prev: AdvancedState): AdvancedState {
  if (!prev.enabled) return prev;
  return { ...prev, enabled: false, applied: prev.draft, revision: prev.revision + 1 };
}

export interface LoadedDocuments<R = FindRequest> {
  page: DocumentPage;
  request: R;
  /** The grid's filters, which `request` holds in another form. */
  filters: FilterClause[];
  revision: number;
  /** `AdvancedState.revision` the page was asked for with. */
  advancedRevision: number;
}

/**
 * What the grid may say about the loaded page. It cannot see an Advanced filter, so a page loaded
 * for another one is left out, or its end would be taken for the new filter's.
 */
export function gridPage(
  loaded: LoadedDocuments<Pick<FindRequest, 'limit' | 'skip'>> | null,
  advancedRevision: number,
): { total?: number; loadedPage?: LoadedPage } {
  if (!loaded || loaded.advancedRevision !== advancedRevision) return {};
  const { page, request, filters, revision } = loaded;
  return {
    total: page.total ?? undefined,
    loadedPage: page.error
      ? undefined
      : { limit: request.limit, offset: request.skip, filters, rowCount: page.documents.length, revision },
  };
}
