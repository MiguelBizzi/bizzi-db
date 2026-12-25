import type {
  ImportEncoding,
  ImportErrorCode,
  ImportFileInfo,
  ImportOptions,
  ImportParseResult,
  ImportRow,
  ImportSummary,
} from '@db/shared';
import type { T } from '../../i18n';
import type { ColumnDefinition, DatabaseDialect, PendingImport } from '../../types';
import type { DocEditError } from '../document/docEdit';
import { invokeErrorMessage } from '../invokeError';
import { defaultFields, fieldPathIssue, type DocumentField } from './documentRows';
import type { ImportTarget } from './importTarget';
import { autoMap, mappingIssues, type ColumnMapping, type MappingIssue } from './mapping';
import { SAMPLE_ROWS, scanImport, type ScanIo, type ScanResult, type ScanTarget } from './scanImport';

export const RESCAN_DELAY_MS = 250;
export const KNOWN_FIELDS_WAIT_MS = 3000;

export interface ImportSessionIo extends Pick<ScanIo, 'check'> {
  /** Resolves to `null` when the user cancels. */
  pick(title: string): Promise<ImportFileInfo | null>;
  parse(id: string, options: ImportOptions): Promise<ImportParseResult>;
  rows(id: string, offset: number, limit: number): Promise<ImportRow[]>;
  release(id: string): Promise<void>;
  /** Fields the collection's documents hold today, for their types. */
  knownFields(): Promise<ColumnDefinition[]>;
  /** Runs `run` after `ms`; the result cancels it. */
  later?(run: () => void, ms: number): () => void;
}

/** What the user chose. `null` leaves it to detection. */
export interface FileOptions {
  encoding: ImportEncoding | null;
  delimiter: string | null;
  hasHeader: boolean;
}

export interface FieldChoice extends DocumentField {
  included: boolean;
}

export type FileError = { code: ImportErrorCode; line?: number } | { message: string };

export interface ImportState {
  file: ImportFileInfo;
  phase: 'reading' | 'failed' | 'ready';
  /** Set while `phase` is `failed`. */
  error: FileError | null;
  options: FileOptions;
  /** Another encoding or delimiter can still help. Stays on while the file is read again. */
  offersOptions: boolean;
  emptyAsNull: boolean;
  /** From the last parse that worked, so it can be older than `options`. */
  summary: ImportSummary | null;
  firstRows: ImportRow[];
  /** For a table. */
  mapping: ColumnMapping;
  /** For a collection. */
  fields: FieldChoice[];
  /** `null` until the rows are checked with the current mapping. */
  scan: ScanResult | null;
  scanned: number;
  scanError: string | null;
  skipErrors: boolean;
}

export interface ImportProblems {
  mapping: MappingIssue[];
  /** Why no document can hold the fields together. */
  field: DocEditError | null;
}

const NO_PROBLEMS: ImportProblems = { mapping: [], field: null };

const DETECT: FileOptions = { encoding: null, delimiter: null, hasHeader: true };

const UNCHECKED = { scan: null, scanned: 0, scanError: null, skipErrors: false };

function openedState(file: ImportFileInfo): ImportState {
  return {
    ...UNCHECKED,
    file,
    phase: 'reading',
    error: null,
    options: DETECT,
    offersOptions: false,
    emptyAsNull: true,
    summary: null,
    firstRows: [],
    mapping: [],
    fields: [],
  };
}

const sameColumns = (a: string[], b: string[] | undefined) =>
  b !== undefined && a.length === b.length && a.every((column, i) => column === b[i]);

function startTimer(run: () => void, ms: number): () => void {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
}

/**
 * Asks for a file, one picker at a time. `null` when the user cancels, a picker is open already, or
 * the file is not wanted any more, which releases it.
 */
export function createFilePicker(io: Pick<ImportSessionIo, 'pick' | 'release'>) {
  let open = false;
  return async (title: string, stillWanted: () => boolean): Promise<ImportFileInfo | null> => {
    if (open) return null;
    open = true;
    try {
      const file = await io.pick(title);
      if (!file || stillWanted()) return file;
      io.release(file.id).catch(() => undefined);
      return null;
    } finally {
      open = false;
    }
  };
}

export interface ImportSessionInput {
  file: ImportFileInfo;
  target: ImportTarget;
  dialect: DatabaseDialect;
}

export type ImportSession = ReturnType<typeof createImportSession>;

/** The import dialog's state, from an opened file to checked rows. It owns the file and releases it once. */
export function createImportSession({ file, target, dialect }: ImportSessionInput, io: ImportSessionIo, currentT: () => T) {
  const { later = startTimer } = io;
  const listeners = new Set<() => void>();
  const pickFile = createFilePicker(io);
  let state = openedState(file);
  let started = false;
  let stopping = false;
  let closed = false;
  /** Rust answers a parse that a newer one replaced, and refuses rows while one runs or after it failed. */
  let latestParse = 0;
  let running: AbortController | null = null;
  let cancelTimer: (() => void) | null = null;
  /** `null` until the sample arrives; empty when it failed, which leaves every field on `auto`. */
  let known: ColumnDefinition[] | null = null;
  let samplingFields = false;
  /** Set while the check of a CSV file waits for the collection's types; calling it starts the check. */
  let endFieldsWait: (() => void) | null = null;
  let fieldsEdited = false;

  const update = (part: Partial<ImportState>) => {
    state = { ...state, ...part };
    for (const listener of listeners) listener();
  };

  const release = (id: string) => {
    io.release(id).catch(() => undefined);
  };

  const includedFields = (): DocumentField[] =>
    state.fields.filter(({ included }) => included).map(({ source, path, type }) => ({ source, path, type }));

  const scanTarget = (): ScanTarget => {
    if (target.kind === 'table') return { kind: 'sql', table: target.table, dialect, mapping: state.mapping };
    if (state.summary?.format === 'json') return { kind: 'jsonDocuments' };
    return { kind: 'csvDocuments', fields: includedFields() };
  };

  const problems = (): ImportProblems => {
    const current = scanTarget();
    if (state.phase !== 'ready' || current.kind === 'jsonDocuments') return NO_PROBLEMS;
    if (current.kind === 'sql') return { mapping: mappingIssues(current.mapping), field: null };
    if (current.fields.length === 0) return { mapping: [{ kind: 'nothingMapped' }], field: null };
    return { mapping: [], field: fieldPathIssue(current.fields) };
  };

  const stopScan = () => {
    running?.abort();
    running = null;
    cancelTimer?.();
    cancelTimer = null;
  };

  const scan = async () => {
    const { summary, emptyAsNull } = state;
    if (!summary) return;
    const { id } = state.file;
    const { rowCount, columns, format } = summary;
    const controller = new AbortController();
    const { signal } = controller;
    running = controller;
    try {
      const result = await scanImport(
        { rowCount, columns, format, emptyAsNull, target: scanTarget() },
        {
          rows: (offset, limit) => io.rows(id, offset, limit),
          check: io.check,
          onProgress: (scanned) => {
            if (!signal.aborted) update({ scanned });
          },
          signal,
        },
        currentT()
      );
      if (result && !signal.aborted) update({ scan: result });
    } catch (error) {
      if (!signal.aborted) update({ scanError: invokeErrorMessage(error, undefined, currentT()) });
    }
  };

  const canScan = () => {
    if (endFieldsWait && scanTarget().kind === 'csvDocuments') return false;
    const { mapping, field } = problems();
    return state.phase === 'ready' && mapping.length === 0 && !field;
  };

  const change = (part: Partial<ImportState>) => {
    if (closed) return;
    stopScan();
    update({ ...part, ...UNCHECKED });
    if (canScan()) {
      cancelTimer = later(() => {
        cancelTimer = null;
        void scan();
      }, RESCAN_DELAY_MS);
    }
  };

  const fieldsFor = (columns: string[]): FieldChoice[] =>
    defaultFields(columns, known ?? []).map((field) => ({ ...field, included: true }));

  const waitForFields = () => {
    const cancel = later(() => endFieldsWait?.(), KNOWN_FIELDS_WAIT_MS);
    endFieldsWait = () => {
      endFieldsWait = null;
      cancel();
      if (!closed && scanTarget().kind === 'csvDocuments' && canScan()) void scan();
    };
  };

  /** Types that arrive after the wait still apply, and restart the check. */
  const sampleFields = async () => {
    if (samplingFields) return;
    samplingFields = true;
    waitForFields();
    known = await io.knownFields().catch(() => []);
    const { summary } = state;
    if (!closed && !fieldsEdited && summary && state.fields.length > 0) {
      const fields = fieldsFor(summary.columns);
      if (fields.some(({ type }, i) => type !== state.fields[i].type)) {
        if (endFieldsWait) update({ fields });
        else change({ fields });
      }
    }
    endFieldsWait?.();
  };

  const columnsFor = ({ columns, format }: ImportSummary): Pick<ImportState, 'mapping' | 'fields'> => {
    if (target.kind === 'table') return { mapping: autoMap(columns, target.table), fields: [] };
    if (format === 'json') return { mapping: [], fields: [] };
    fieldsEdited = false;
    return { mapping: [], fields: fieldsFor(columns) };
  };

  const load = async () => {
    stopScan();
    const parse = (latestParse += 1);
    const isStale = () => closed || parse !== latestParse;
    update({ ...UNCHECKED, phase: 'reading', error: null, firstRows: [] });
    const { options } = state;
    const { id } = state.file;
    const fail = (error: FileError) => {
      const fixable = 'code' in error && error.code !== 'tooLarge' && error.code !== 'unreadable';
      update({ phase: 'failed', error, offersOptions: state.offersOptions || fixable });
    };
    try {
      const { summary, error } = await io.parse(id, { format: null, ...options });
      if (isStale()) return;
      if (!summary) {
        fail(error ?? { code: 'unreadable' });
        return;
      }
      const previous = state.summary;
      const kept = previous?.format === summary.format && sameColumns(summary.columns, previous.columns);
      if (target.kind === 'collection' && summary.format === 'csv') void sampleFields();
      const firstRows = await io.rows(id, 0, SAMPLE_ROWS);
      if (isStale()) return;
      update({
        phase: 'ready',
        offersOptions: true,
        summary,
        firstRows,
        ...(!kept && columnsFor(summary)),
        ...(!previous && { emptyAsNull: summary.format === 'csv' }),
      });
      if (canScan()) void scan();
    } catch (error) {
      if (!isStale()) fail({ message: invokeErrorMessage(error, undefined, currentT()) });
    }
  };

  const close = () => {
    if (closed) return;
    closed = true;
    stopScan();
    endFieldsWait?.();
    release(state.file.id);
  };

  return {
    state: () => state,
    isClosed: () => closed,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    target: scanTarget,
    problems,

    start() {
      stopping = false;
      if (started) return;
      started = true;
      void load();
    },
    /** Closes the session unless `start` follows at once, as when StrictMode mounts the dialog twice. */
    stop() {
      stopping = true;
      queueMicrotask(() => {
        if (stopping) close();
      });
    },

    async chooseFile(title: string) {
      const picked = await pickFile(title, () => !closed);
      if (!picked) return;
      stopScan();
      release(state.file.id);
      state = openedState(picked);
      void load();
    },

    setOptions(options: Partial<FileOptions>) {
      if (closed) return;
      state = { ...state, options: { ...state.options, ...options } };
      void load();
    },
    setEmptyAsNull: (emptyAsNull: boolean) => change({ emptyAsNull }),
    setMapping: (source: number, column: string | null) =>
      change({ mapping: state.mapping.map((current, i) => (i === source ? column : current)) }),
    setField(source: number, part: Partial<Pick<FieldChoice, 'path' | 'type' | 'included'>>) {
      fieldsEdited = true;
      change({ fields: state.fields.map((field) => (field.source === source ? { ...field, ...part } : field)) });
    },
    setSkipErrors: (skipErrors: boolean) => update({ skipErrors }),
  };
}

/** What a confirmed import stages, or `null` before the rows are checked and once the dialog closed. */
export function pendingImportOf(session: Pick<ImportSession, 'state' | 'target' | 'isClosed'>): PendingImport | null {
  const { scan, summary, file } = session.state();
  if (!scan || !summary || session.isClosed()) return null;
  const target = session.target();
  const columns =
    target.kind === 'sql'
      ? target.mapping.filter((column) => column !== null)
      : target.kind === 'csvDocuments'
        ? target.fields.map(({ path }) => path)
        : summary.columns;
  return {
    id: crypto.randomUUID(),
    fileName: file.name,
    rowCount: scan.rowCount - scan.errorRows,
    columns,
    sample: scan.sample,
    payload: scan.payload,
  };
}
