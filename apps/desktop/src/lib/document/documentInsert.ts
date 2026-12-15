import type { ColumnDefinition, DocValue, TableSchema } from '@db/shared';
import { tEn, type T } from '../../i18n';
import type { InsertExtraField, InsertFieldState, InsertFormPreview } from '../insertRow';
import { convertScalar, DocEditError, SCALAR_TYPES, scalarText, scalarTypeOf, type ScalarType } from './docEdit';
import { scalarTypeForColumn } from './documentCellCodec';
import { formatEditable, formatShell } from './docTree';

/** `ejson`: the input is editable JSON text, sent as typed (objects, arrays, and any other BSON value). */
export type InsertValueType = ScalarType | 'ejson';

export type ExtraField = InsertExtraField;

export const INSERT_VALUE_TYPES: { value: InsertValueType; label: string }[] = [
  ...SCALAR_TYPES.map(({ type, label }) => ({ value: type as InsertValueType, label })),
  { value: 'ejson', label: tEn('document.insert.objectOrArray') },
];

/** The type options with the JSON entry named in the reader's language. */
export function insertValueTypes(t: T): { value: InsertValueType; label: string }[] {
  return INSERT_VALUE_TYPES.map((entry) =>
    entry.value === 'ejson' ? { ...entry, label: t('document.insert.objectOrArray') } : entry
  );
}

const JSON_COLUMNS = new Set(['object', 'array']);

export function valueTypeForColumn(column: ColumnDefinition): InsertValueType {
  return JSON_COLUMNS.has(column.type) ? 'ejson' : scalarTypeForColumn(column);
}

const isValueType = (type: string | undefined): type is InsertValueType =>
  type !== undefined && INSERT_VALUE_TYPES.some(({ value }) => value === type);

/**
 * The drawer reads a column default as "may be left out" and starts the field
 * in Default mode, which for a document means the key is omitted (and `_id`
 * is then assigned by the server). Without one, `_id` would be required and
 * every other field would start as null.
 */
export function documentInsertTable(table: TableSchema, t: T = tEn): TableSchema {
  return {
    ...table,
    columns: table.columns.map((column) => ({
      ...column,
      defaultValue: column.name === '_id' ? 'new ObjectId' : t('document.insert.fieldLeftOut'),
    })),
  };
}

export function documentInsertFields(columns: ColumnDefinition[]): Record<string, InsertFieldState> {
  return Object.fromEntries(
    columns.map((column) => [column.name, { mode: 'default', input: '', valueType: valueTypeForColumn(column) }]),
  );
}

/** The drawer's fields for a copy of `doc`: each value keeps its own type, and `_id` is left to the server. */
export function cloneInsertFields(columns: ColumnDefinition[], doc: DocValue): Record<string, InsertFieldState> {
  const entries = doc.t === 'object' ? doc.entries : [];
  const fields = documentInsertFields(columns);
  for (const column of columns) {
    if (column.name === '_id') continue;
    const value = entries.find(([key]) => key === column.name)?.[1];
    if (!value) continue;
    if (value.t === 'null') {
      fields[column.name] = { ...fields[column.name], mode: 'null' };
      continue;
    }
    const scalar = scalarTypeOf(value);
    fields[column.name] = scalar
      ? { mode: 'value', input: scalarText(value), valueType: scalar }
      : { mode: 'value', input: formatEditable(value), valueType: 'ejson' };
  }
  return fields;
}

function valueText(name: string, type: InsertValueType, input: string): string {
  if (type === 'ejson') {
    const trimmed = input.trim();
    if (trimmed === '') throw new DocEditError('document.edit.enterJson', {}, name);
    return trimmed.replaceAll('\n', '\n  ');
  }
  try {
    return formatEditable(convertScalar(input, type));
  } catch (error) {
    if (error instanceof DocEditError) throw new DocEditError(error.key, error.params, name);
    throw error;
  }
}

/**
 * The editable text of the document the Insert Row drawer describes. Throws
 * `DocEditError` when a value does not fit its type or a new field's name is
 * empty or taken.
 */
export function insertDocumentText(
  columns: ColumnDefinition[],
  fields: Record<string, InsertFieldState>,
  extra: ExtraField[],
  now: Date = new Date(),
): string {
  const lines: string[] = [];
  for (const column of columns) {
    const field = fields[column.name];
    if (!field || field.mode === 'default') continue;
    const key = JSON.stringify(column.name);
    if (field.mode === 'null') lines.push(`${key}: null`);
    else if (field.mode === 'now') lines.push(`${key}: ${formatEditable({ t: 'date', v: now.toISOString() })}`);
    else {
      const type = isValueType(field.valueType) ? field.valueType : valueTypeForColumn(column);
      lines.push(`${key}: ${valueText(column.name, type, field.input)}`);
    }
  }
  const names = new Set(columns.map((column) => column.name));
  for (const field of extra) {
    const name = field.name.trim();
    if (name === '') throw new DocEditError('document.edit.fieldNeedsName');
    if (names.has(name)) throw new DocEditError('document.edit.fieldTaken', { name });
    names.add(name);
    const type = isValueType(field.type) ? field.type : 'string';
    lines.push(`${JSON.stringify(name)}: ${valueText(name, type, field.value)}`);
  }
  return lines.length === 0 ? '{}' : `{\n  ${lines.join(',\n  ')}\n}`;
}

export const EMPTY_INSERT_TEMPLATE = '{\n  \n}';

/** The Insert-as-JSON editor's starting text: an empty object, or a copy of `document` with `_id` left to the server. */
export function jsonInsertTemplate(document: DocValue | null): string {
  if (document?.t !== 'object') return EMPTY_INSERT_TEMPLATE;
  const entries = document.entries.filter(([key]) => key !== '_id');
  return entries.length === 0 ? EMPTY_INSERT_TEMPLATE : formatShell({ t: 'object', entries });
}

export interface JsonEditorStart {
  text: string;
  /** True when the text holds what was typed in the Insert form. */
  carried: boolean;
  /** Set when the form had values that could not be carried over. */
  warning?: string;
}

/**
 * The JSON editor's text when it opens, from the Insert form it replaces (`null` for the menu command).
 * A form left as it opened gives the template; a changed one gives its own document in shell notation.
 * `parse` reads the form's Extended JSON preview back into a value.
 */
export async function jsonEditorStart(
  form: (InsertFormPreview & { cloneOf: DocValue | null }) | null,
  parse: (text: string) => Promise<DocValue>,
  t: T = tEn,
): Promise<JsonEditorStart> {
  const template = jsonInsertTemplate(form?.cloneOf ?? null);
  if (!form) return { text: template, carried: false };
  const { current, initial } = form;
  if (current.text === initial.text && current.error === initial.error) return { text: template, carried: false };
  const startingFrom = t(form.cloneOf ? 'document.insert.startingFromClone' : 'document.insert.startingFromEmpty');
  const fallback = (reason: string): JsonEditorStart => ({
    text: template,
    carried: false,
    warning: t('document.insert.notCarried', { reason: reason.replace(/\.?$/, '.'), startingFrom }),
  });
  if (current.error !== undefined) return fallback(current.error);
  let doc: DocValue;
  try {
    doc = await parse(current.text);
  } catch (error) {
    return fallback(error instanceof Error ? error.message : String(error));
  }
  const empty = doc.t === 'object' && doc.entries.length === 0;
  return { text: empty ? EMPTY_INSERT_TEMPLATE : formatShell(doc), carried: true };
}
