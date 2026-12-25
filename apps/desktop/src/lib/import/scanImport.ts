import type { DocumentProblem, ImportFormat, ImportPayload, ImportRow, ImportSampleValue } from '@db/shared';
import { tEn, type T } from '../../i18n';
import type { ColumnDefinition, DatabaseDialect, TableSchema } from '../../types';
import type { DocEditError } from '../document/docEdit';
import { moduleFor } from '../dialectQuote';
import { MessageError } from '../messageError';
import { localizeInvokeError } from '../rustMessages';
import { convertCell, type CellIssue, type InsertValue } from './convertCell';
import { cellText, documentReader, type DocumentField } from './documentRows';
import { InsertScriptBuilder } from './importSql';
import { mappingIssues, type ColumnMapping } from './mapping';

export const SCAN_PAGE = 1000;
export const MAX_LISTED_ISSUES = 200;
export const SAMPLE_ROWS = 20;
const MAX_VALUE_LENGTH = 80;
/** One frame at 60 Hz. */
const SLICE_MS = 16;

export type ScanTarget =
  | { kind: 'sql'; table: TableSchema; dialect: DatabaseDialect; mapping: ColumnMapping }
  | { kind: 'jsonDocuments' }
  | { kind: 'csvDocuments'; fields: DocumentField[] };

export type RowShapeIssue = 'strayQuote' | 'extraCells';

/** What is wrong with how the file writes the row, whatever its cells hold. */
export const rowShapeIssues = ({ strayQuote, extraCells }: ImportRow): RowShapeIssue[] => [
  ...(strayQuote ? (['strayQuote'] as const) : []),
  ...(extraCells ? (['extraCells'] as const) : []),
];

/**
 * `line` and `column` are the file's own. `value` is only the start of a long value. `row` counts the
 * file's rows from 0 and is what identifies one: many JSON records can share a line.
 */
export interface RowIssue {
  row: number;
  line: number;
  column?: string;
  value?: string;
  issue: CellIssue | RowShapeIssue | { message: string };
}

/** An issue before the scan adds which row it is in. */
type Found = Omit<RowIssue, 'row'>;

/** By table column, by field path for CSV documents, by file column for JSON ones. */
type SampleRow = Record<string, ImportSampleValue>;

export interface ScanResult {
  rowCount: number;
  errorRows: number;
  /** All of them, listed or not; a row can have several. */
  issueCount: number;
  /** The first `MAX_LISTED_ISSUES`. */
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
  /** One problem or `null` per document, in order. */
  check(documents: string[]): Promise<(DocumentProblem | null)[]>;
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

function sampleValue(value: InsertValue): ImportSampleValue {
  switch (value.k) {
    case 'default':
      return { default: true };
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

const incomplete = () => new MessageError('lib.import.incomplete');

interface CheckedRow {
  issues: Found[];
  /** Goes through `io.check` before the row counts as valid. `issueAt` takes a 1-based line of `text`. */
  document?: { text: string; issueAt(line: number | undefined, issue: { message: string }): Found };
  addToPayload(): void;
  sample(): SampleRow;
}

interface RowTarget {
  check(row: ImportRow): CheckedRow;
  payload(): ImportPayload;
}

function cellIssue(row: ImportRow, source: number, columns: string[], issue: RowIssue['issue']): Found {
  const value = cellText(row.cells[source]);
  return { line: row.line, column: columns[source], ...(value !== null && { value: shorten(value) }), issue };
}

/** `convertCell`, plus what the engine refuses in an identity column. */
export function insertValue(
  cell: ImportRow['cells'][number],
  column: ColumnDefinition,
  dialect: DatabaseDialect,
  options: Pick<ScanInput, 'emptyAsNull' | 'format'>
): ReturnType<typeof convertCell> {
  const result = convertCell(cell, column, { ...options, dialect });
  // An engine with IDENTITY_INSERT refuses DEFAULT and NULL in the column while it is on.
  const refused =
    'value' in result &&
    (result.value.k === 'default' || result.value.k === 'null') &&
    column.identity != null &&
    moduleFor(dialect).capabilities.identityColumns;
  return refused ? { issue: 'required' } : result;
}

export function documentIssue(error: DocEditError, t: T): RowIssue['issue'] {
  return error.key === 'document.edit.doubleChanges' ? 'tooPrecise' : { message: error.text(t) };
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
  const builder = new InsertScriptBuilder(table, mapped.map(({ column }) => column.name), dialect);
  return {
    check(row) {
      const issues: Found[] = [];
      const values: InsertValue[] = [];
      for (const { source, column } of mapped) {
        const result = insertValue(row.cells[source], column, dialect, input);
        if ('issue' in result) {
          issues.push(cellIssue(row, source, input.columns, result.issue));
          continue;
        }
        values.push(result.value);
      }
      return {
        issues,
        addToPayload: () => builder.add(values),
        sample: () => Object.fromEntries(mapped.map(({ column }, i) => [column.name, sampleValue(values[i])])),
      };
    },
    payload: () => ({ kind: 'sql', ...builder.finish() }),
  };
}

function jsonTarget({ columns }: ScanInput): RowTarget {
  const documents: string[] = [];
  return {
    check(row) {
      const { line, raw } = row;
      if (raw === undefined) throw incomplete();
      return {
        issues: [],
        document: {
          text: raw,
          issueAt: (at = 1, issue) => ({ line: line + at - 1, value: shorten(raw), issue }),
        },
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
      const { text, sample, errors, sourceAt } = read(row.cells);
      return {
        issues: errors.map(({ source, error }) => cellIssue(row, source, input.columns, documentIssue(error, t))),
        document: {
          text,
          issueAt(at, issue) {
            const source = at === undefined ? undefined : sourceAt(at);
            return source === undefined ? { line: row.line, issue } : cellIssue(row, source, input.columns, issue);
          },
        },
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
      return jsonTarget(input);
    case 'csvDocuments':
      return csvTarget(target.fields, input, t);
  }
}

async function scanRows(input: ScanInput, io: ScanIo, t: T): Promise<ScanResult | null> {
  const { signal, now = () => performance.now(), pause = nextTask } = io;
  const { rowCount, columns } = input;
  const target = rowTarget(input, t);
  const issues: RowIssue[] = [];
  const sample: SampleRow[] = [];
  let issueCount = 0;
  let errorRows = 0;

  const settle = (row: CheckedRow, index: number) => {
    if (row.issues.length > 0) {
      errorRows += 1;
      issueCount += row.issues.length;
      const listed = row.issues.slice(0, MAX_LISTED_ISSUES - issues.length);
      issues.push(...listed.map((issue) => ({ row: index, ...issue })));
      return;
    }
    row.addToPayload();
    if (sample.length < SAMPLE_ROWS) sample.push(row.sample());
  };

  /** Runs `step` for each row of a page, pausing between rows once the work has taken a slice. */
  const inSlices = async (count: number, step: (index: number) => void) => {
    let sliceStart = now();
    for (let i = 0; i < count; i += 1) {
      if (now() - sliceStart > SLICE_MS) {
        await pause();
        if (signal.aborted) return;
        sliceStart = now();
      }
      step(i);
    }
  };

  for (let offset = 0; offset < rowCount; offset += SCAN_PAGE) {
    if (signal.aborted) return null;
    const limit = Math.min(SCAN_PAGE, rowCount - offset);
    const rows = await io.rows(offset, limit);
    if (signal.aborted) return null;
    if (rows.length !== limit || rows.some((row) => row.cells.length !== columns.length)) throw incomplete();

    const unsettled: CheckedRow[] = [];
    await inSlices(rows.length, (i) => {
      const row = rows[i];
      const checked = target.check(row);
      checked.issues.unshift(...rowShapeIssues(row).map((issue) => ({ line: row.line, issue })));
      if (checked.document) unsettled.push(checked);
      else settle(checked, offset + i);
    });
    if (signal.aborted) return null;

    const texts = unsettled.flatMap(({ issues: found, document }) =>
      document && found.length === 0 ? [document.text] : []
    );
    const problems = texts.length > 0 ? await io.check(texts) : [];
    if (signal.aborted) return null;
    if (problems.length !== texts.length) throw incomplete();
    let answered = 0;
    await inSlices(unsettled.length, (i) => {
      const row = unsettled[i];
      const problem = row.issues.length === 0 ? problems[answered++] : null;
      if (problem && row.document) {
        const message = shortenQuoted(localizeInvokeError(problem.message, t));
        row.issues.push(row.document.issueAt(problem.line, { message }));
      }
      settle(row, offset + i);
    });
    if (signal.aborted) return null;
    io.onProgress(offset + limit);
  }
  if (signal.aborted) return null;
  return { rowCount, errorRows, issueCount, issues, sample, payload: target.payload() };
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
