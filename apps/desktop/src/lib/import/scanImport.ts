import type { ImportFormat, ImportPayload, ImportRow } from '@db/shared';
import { tEn, type T } from '../../i18n';
import type { DatabaseDialect, TableSchema } from '../../types';
import { moduleFor } from '../dialectQuote';
import { MessageError } from '../messageError';
import { localizeInvokeError } from '../rustMessages';
import { convertCell, type CellIssue, type InsertValue } from './convertCell';
import { cellText, documentReader, type DocumentField } from './documentRows';
import { InsertScriptBuilder } from './importSql';
import { mappingIssues, type ColumnMapping } from './mapping';

export const SCAN_PAGE = 1000;
export const MAX_LISTED_ISSUES = 200;
const SAMPLE_ROWS = 20;
const MAX_VALUE_LENGTH = 80;
/** One frame at 60 Hz. */
const SLICE_MS = 16;

export type ScanTarget =
  | { kind: 'sql'; table: TableSchema; dialect: DatabaseDialect; mapping: ColumnMapping }
  | { kind: 'jsonDocuments' }
  | { kind: 'csvDocuments'; fields: DocumentField[] };

/** `column` is the file's name for it. `value` is only the start of a long value. */
export interface RowIssue {
  line: number;
  column?: string;
  value?: string;
  issue: CellIssue | 'extraCells' | { message: string };
}

/** By table column, by field path for CSV documents, by file column for JSON ones. */
type SampleRow = Record<string, string | null>;

export interface ScanResult {
  rowCount: number;
  errorRows: number;
  /** The first `MAX_LISTED_ISSUES`; a row can have several. */
  issues: RowIssue[];
  /** The first rows of `payload`, in the same order. */
  sample: SampleRow[];
  payload: ImportPayload;
}

export interface ScanInput {
  rowCount: number;
  columns: string[];
  target: ScanTarget;
  emptyAsNull: boolean;
  format: ImportFormat;
}

export interface ScanIo {
  rows(offset: number, limit: number): Promise<ImportRow[]>;
  check(documents: string[]): Promise<(string | null)[]>;
  onProgress(done: number): void;
  signal: AbortSignal;
  /** Milliseconds, for deciding when to pause. */
  now?(): number;
  pause?(): Promise<void>;
}

/** Unlike a timer, a message is not slowed down while the window is hidden. */
function nextTask(): Promise<void> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });
}

function shorten(value: string): string {
  if (value.length <= MAX_VALUE_LENGTH) return value;
  const splitsPair = /[\uD800-\uDBFF]/.test(value[MAX_VALUE_LENGTH - 1]);
  return value.slice(0, splitsPair ? MAX_VALUE_LENGTH - 1 : MAX_VALUE_LENGTH);
}

/** Parser messages can quote a value from the file, in quotes or as a bare number. */
const shortenQuoted = (message: string) => message.replace(/"(?:[^"\\]|\\.)*"|\S+/g, shorten);

function sampleText(value: InsertValue): string | null {
  switch (value.k) {
    case 'default':
      return 'DEFAULT';
    case 'null':
      return null;
    case 'bool':
      return String(value.v);
    case 'hex':
      return `\\x${value.v}`;
    case 'text':
    case 'bits':
      return value.v;
  }
}

interface CheckedRow {
  issues: RowIssue[];
  addToPayload(): void;
  sample(): SampleRow;
}

interface RowTarget {
  /** `failure` is what `io.check` said about the row's document. */
  check(row: ImportRow, failure: string | null): CheckedRow;
  payload(): ImportPayload;
}

function cellIssue(row: ImportRow, source: number, columns: string[], issue: RowIssue['issue']): RowIssue {
  const value = cellText(row.cells[source]);
  return { line: row.line, column: columns[source], ...(value !== null && { value: shorten(value) }), issue };
}

function sqlTarget(target: ScanTarget & { kind: 'sql' }, input: ScanInput): RowTarget {
  const { table, dialect, mapping } = target;
  if (mappingIssues(mapping).length > 0) throw new Error('The column mapping cannot be imported.');
  const mapped = mapping.flatMap((name, source) => {
    if (name === null) return [];
    const column = table.columns.find((candidate) => candidate.name === name);
    if (!column) throw new Error(`The table has no column ${name}.`);
    return [{ source, column }];
  });
  const { identityColumns } = moduleFor(dialect).capabilities;
  const builder = new InsertScriptBuilder(table, mapped.map(({ column }) => column.name), dialect);
  return {
    check(row) {
      const issues: RowIssue[] = [];
      const values: InsertValue[] = [];
      for (const { source, column } of mapped) {
        const result = convertCell(row.cells[source], column, input);
        if ('issue' in result) {
          issues.push(cellIssue(row, source, input.columns, result.issue));
          continue;
        }
        const { value } = result;
        // An engine with IDENTITY_INSERT refuses DEFAULT and NULL in the column while it is on.
        if (identityColumns && column.identity != null && (value.k === 'default' || value.k === 'null')) {
          issues.push(cellIssue(row, source, input.columns, 'required'));
        }
        values.push(value);
      }
      return {
        issues,
        addToPayload: () => builder.add(values),
        sample: () => Object.fromEntries(mapped.map(({ column }, i) => [column.name, sampleText(values[i])])),
      };
    },
    payload: () => ({ kind: 'sql', ...builder.finish() }),
  };
}

function jsonTarget({ columns }: ScanInput, t: T): RowTarget {
  const documents: string[] = [];
  return {
    check(row, failure) {
      const raw = row.raw!;
      const message = failure === null ? null : shortenQuoted(localizeInvokeError(failure, t));
      return {
        issues: message === null ? [] : [{ line: row.line, value: shorten(raw), issue: { message } }],
        addToPayload: () => documents.push(raw),
        sample: () =>
          Object.fromEntries(
            columns.flatMap((column, i) => {
              const cell = row.cells[i];
              const missing = cell !== null && typeof cell === 'object' && 'missing' in cell;
              return missing ? [] : [[column, cellText(cell)]];
            })
          ),
      };
    },
    payload: () => ({ kind: 'documents', documents }),
  };
}

function csvTarget(fields: DocumentField[], input: ScanInput, t: T): RowTarget {
  const documents: string[] = [];
  const read = documentReader(fields, input);
  return {
    check(row) {
      const { text, sample, errors } = read(row.cells);
      return {
        issues: errors.map(({ source, error }) =>
          cellIssue(row, source, input.columns, { message: error.text(t) })
        ),
        addToPayload: () => documents.push(text),
        sample: () => sample,
      };
    },
    payload: () => ({ kind: 'documents', documents }),
  };
}

function rowTarget(input: ScanInput, t: T): RowTarget {
  const { target } = input;
  switch (target.kind) {
    case 'sql':
      return sqlTarget(target, input);
    case 'jsonDocuments':
      return jsonTarget(input, t);
    case 'csvDocuments':
      return csvTarget(target.fields, input, t);
  }
}

const incomplete = () => new MessageError('lib.import.incomplete');

async function scanRows(input: ScanInput, io: ScanIo, t: T): Promise<ScanResult | null> {
  const { signal, now = () => performance.now(), pause = nextTask } = io;
  const { rowCount, columns } = input;
  const target = rowTarget(input, t);
  const checksDocuments = input.target.kind === 'jsonDocuments';
  const issues: RowIssue[] = [];
  const sample: SampleRow[] = [];
  let errorRows = 0;

  for (let offset = 0; offset < rowCount; offset += SCAN_PAGE) {
    if (signal.aborted) return null;
    const limit = Math.min(SCAN_PAGE, rowCount - offset);
    const rows = await io.rows(offset, limit);
    if (signal.aborted) return null;
    if (rows.length !== limit || rows.some((row) => row.cells.length !== columns.length)) throw incomplete();

    let failures: (string | null)[] = [];
    if (checksDocuments) {
      const documents = rows.flatMap((row) => row.raw ?? []);
      if (documents.length !== limit) throw incomplete();
      failures = await io.check(documents);
      if (signal.aborted) return null;
      if (failures.length !== limit) throw incomplete();
    }

    let sliceStart = now();
    for (const [i, row] of rows.entries()) {
      if (now() - sliceStart > SLICE_MS) {
        await pause();
        if (signal.aborted) return null;
        sliceStart = now();
      }
      const checked = target.check(row, failures[i] ?? null);
      if (row.extraCells) checked.issues.unshift({ line: row.line, issue: 'extraCells' });
      if (checked.issues.length > 0) {
        errorRows += 1;
        issues.push(...checked.issues.slice(0, MAX_LISTED_ISSUES - issues.length));
        continue;
      }
      checked.addToPayload();
      if (sample.length < SAMPLE_ROWS) sample.push(checked.sample());
    }
    io.onProgress(offset + limit);
  }
  return signal.aborted ? null : { rowCount, errorRows, issues, sample, payload: target.payload() };
}

/**
 * Checks every row of the file and builds what is staged, in one pass. `null` when aborted. Rejects
 * when a page fails or rows are missing, and when the mapping or the fields could never be imported.
 */
export async function scanImport(input: ScanInput, io: ScanIo, t: T = tEn): Promise<ScanResult | null> {
  try {
    return await scanRows(input, io, t);
  } catch (error) {
    // An abort releases the file, so a page still on its way then fails.
    if (io.signal.aborted) return null;
    throw error;
  }
}
