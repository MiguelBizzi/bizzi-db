import type { ImportRow, ImportSampleValue } from '@db/shared';
import type { T } from '../../i18n';
import { formatCellValue } from '../pendingChanges';
import type { InsertValue } from './convertCell';
import { cellText, documentReader, fieldPathIssue } from './documentRows';
import { documentIssue, insertValue, rowShapeIssues, type RowIssue, type ScanInput } from './scanImport';

/** Wider than a preview column at any text size. */
const MAX_TEXT = 200;

export interface PreviewCell {
  /** `missing`: the document leaves the field out. */
  kind: 'value' | 'null' | 'default' | 'missing';
  text: string;
  issue?: RowIssue['issue'];
}

export interface PreviewRow {
  /** From 0, in the file. */
  row: number;
  line: number;
  /** Problems of the row that no cell shows. */
  issues: RowIssue['issue'][];
  cells: PreviewCell[];
}

export interface ImportPreviewData {
  columns: string[];
  rows: PreviewRow[];
}

const NOTHING: ImportPreviewData = { columns: [], rows: [] };

export const cutText = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text);

const NULL_CELL: PreviewCell = { kind: 'null', text: 'NULL' };
const DEFAULT_CELL: PreviewCell = { kind: 'default', text: 'DEFAULT' };
const MISSING_CELL: PreviewCell = { kind: 'missing', text: '' };
const valueCell = (text: string): PreviewCell => ({ kind: 'value', text: cutText(text) });

/** A cell as the file has it. */
export function fileCell(cell: ImportRow['cells'][number] | undefined): PreviewCell {
  if (cell === undefined || (cell !== null && typeof cell === 'object' && 'missing' in cell)) return MISSING_CELL;
  const text = cellText(cell);
  return text === null ? NULL_CELL : valueCell(text);
}

function insertedCell(value: InsertValue): PreviewCell {
  switch (value.k) {
    case 'default':
      return DEFAULT_CELL;
    case 'null':
      return NULL_CELL;
    case 'bool':
      return valueCell(formatCellValue(value.v));
    case 'hex':
      return valueCell(`\\x${value.v.slice(0, MAX_TEXT)}`);
    case 'text':
    case 'bits':
      return valueCell(value.v);
  }
}

/** A staged import's own copy of a value. */
export function sampleCell(row: Record<string, ImportSampleValue>, column: string): PreviewCell {
  if (!Object.hasOwn(row, column)) return MISSING_CELL;
  const value = row[column];
  if (value === null) return NULL_CELL;
  return typeof value === 'object' ? DEFAULT_CELL : valueCell(value);
}

/** The file's first rows as they will be inserted. `checked` holds what the scan found, for documents the server refused. */
export function previewRows(
  rows: ImportRow[],
  input: Pick<ScanInput, 'columns' | 'target' | 'emptyAsNull' | 'format'>,
  checked: RowIssue[],
  t: T
): ImportPreviewData {
  const { target, columns } = input;

  const preview = (
    names: string[],
    sources: number[],
    cellsOf: (row: ImportRow) => PreviewCell[]
  ): ImportPreviewData => ({
    columns: names,
    rows: rows.map((row, index) => {
      // A table's problems are all found again below; only a server sees some of a document's.
      const found = target.kind === 'sql' ? [] : checked.filter((issue) => issue.row === index);
      const cells = cellsOf(row).map((cell, i): PreviewCell => {
        if (cell.issue) return cell;
        const issue = found.find(({ column }) => column === columns[sources[i]])?.issue;
        return issue ? { ...fileCell(row.cells[sources[i]]), issue } : cell;
      });
      const shape = rowShapeIssues(row);
      const wholeRow = found.filter(
        ({ column, issue }) => column === undefined && !shape.some((known) => known === issue)
      );
      return {
        row: index,
        line: row.line,
        issues: [...shape, ...wholeRow.map(({ issue }) => issue)],
        cells,
      };
    }),
  });

  if (target.kind === 'sql') {
    const mapped = target.mapping.flatMap((name, source) => {
      const column = target.table.columns.find((candidate) => candidate.name === name);
      return column ? [{ source, column }] : [];
    });
    return preview(
      mapped.map(({ column }) => column.name),
      mapped.map(({ source }) => source),
      (row) =>
        mapped.map(({ source, column }) => {
          const result = insertValue(row.cells[source], column, target.dialect, input);
          return 'issue' in result ? { ...fileCell(row.cells[source]), issue: result.issue } : insertedCell(result.value);
        })
    );
  }

  if (target.kind === 'jsonDocuments') {
    return preview(
      columns,
      columns.map((_, i) => i),
      (row) => columns.map((_, i) => fileCell(row.cells[i]))
    );
  }

  const { fields } = target;
  if (fieldPathIssue(fields)) return NOTHING;
  const read = documentReader(fields, input);
  return preview(
    fields.map(({ path }) => path),
    fields.map(({ source }) => source),
    (row) => {
      const { sample, errors } = read(row.cells);
      return fields.map(({ path, source }) => {
        const failed = errors.find((candidate) => candidate.source === source);
        if (failed) return { ...fileCell(row.cells[source]), issue: documentIssue(failed.error, t) };
        return Object.hasOwn(sample, path) ? valueCell(sample[path]) : MISSING_CELL;
      });
    }
  );
}
