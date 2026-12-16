import { tEn, type T } from '../i18n';
import type { ColumnDefinition, DatabaseDialect, TableSchema } from '../types';
import { ident, moduleFor, qualify, stringLiteral } from './dialectQuote';

export type InsertFieldMode = 'default' | 'null' | 'now' | 'value';

export interface InsertFieldState {
  mode: InsertFieldMode;
  input: string;
  /** The value type picked in the drawer, for builders that offer one (documents); SQL ignores it. */
  valueType?: string;
}

/** A field the table has no column for yet, added in the drawer ("Add field"); `type` is one the builder offers. */
export interface InsertExtraField {
  name: string;
  type: string;
  value: string;
}

/** The statement the insert drawer would run, or why its values cannot build one. */
export type InsertPreview = { text: string; error?: undefined } | { text?: undefined; error: string };

/** The insert drawer's statement now and as it opened, so a caller can tell whether anything was typed. */
export interface InsertFormPreview {
  current: InsertPreview;
  initial: InsertPreview;
}

export type InsertSqlValue =
  | { kind: 'omit' }
  | { kind: 'null' }
  | { kind: 'expr'; sql: string }
  | { kind: 'literal'; value: unknown };

function typeName(column: ColumnDefinition): string {
  return column.type.trim().toLowerCase();
}

export function enumValuesFor(column: ColumnDefinition): string[] {
  if (column.enumValues && column.enumValues.length > 0) return column.enumValues;
  const match = column.type.match(/^enum\s*\((.*)\)\s*$/i);
  if (!match) return [];
  return match[1]
    .split(',')
    .map((part) => part.trim().replace(/^'(.*)'$/, '$1').replace(/^"(.*)"$/, '$1'))
    .filter(Boolean);
}

/** A row can hold a value the enum no longer lists; keep it selectable instead of dropping it. */
export function enumEditOptions(column: ColumnDefinition, current: string): string[] {
  const values = enumValuesFor(column);
  if (values.length === 0 || current === '' || values.includes(current)) return values;
  return [current, ...values];
}

export function isTimestampType(type: string): boolean {
  const t = type.trim().toLowerCase();
  if (t.includes('timestamp') || t.includes('datetime')) return true;
  if (t === 'date' || t.startsWith('date(')) return true;
  if (t === 'time' || t.startsWith('time ') || t.startsWith('time(') || t.startsWith('timetz')) {
    return true;
  }
  return false;
}

export function isBooleanType(type: string): boolean {
  const t = type.trim().toLowerCase();
  return t === 'boolean' || t === 'bool' || t === 'bit' || t.startsWith('boolean') || t.startsWith('bool ');
}

export function isReadOnlyColumn(column: ColumnDefinition): boolean {
  if (column.generated != null || column.identity != null) return true;
  return column.type.trim().toLowerCase() === 'rowversion';
}

export function isIntegerType(type: string): boolean {
  return /^(int|int2|int4|int8|integer|smallint|bigint|serial|smallserial|bigserial)\b/i.test(
    type.trim()
  );
}

export function isDecimalType(type: string): boolean {
  return /^(numeric|decimal|real|double|float|money)\b/i.test(type.trim());
}

export function isJsonType(type: string): boolean {
  const t = type.trim().toLowerCase();
  return t === 'json' || t === 'jsonb' || t.startsWith('json');
}

export function isLongTextType(type: string): boolean {
  const t = type.trim().toLowerCase();
  return t === 'text' || t.startsWith('text ') || isJsonType(type);
}

export function hasDefault(column: ColumnDefinition): boolean {
  return Boolean(column.defaultValue);
}

export function isNullable(column: ColumnDefinition): boolean {
  return column.isNullable !== false;
}

export function isRequired(column: ColumnDefinition): boolean {
  if (isReadOnlyColumn(column)) return false;
  return !isNullable(column) && !hasDefault(column);
}

export function initialFieldState(column: ColumnDefinition): InsertFieldState {
  if (isReadOnlyColumn(column) || hasDefault(column)) return { mode: 'default', input: '' };
  if (isNullable(column)) return { mode: 'null', input: '' };
  return { mode: 'value', input: '' };
}

export function initialFields(columns: ColumnDefinition[]): Record<string, InsertFieldState> {
  return Object.fromEntries(columns.map((column) => [column.name, initialFieldState(column)]));
}

export function fieldError(column: ColumnDefinition, field: InsertFieldState, t: T = tEn): string | null {
  if (field.mode === 'default' || field.mode === 'null' || field.mode === 'now') return null;
  const trimmed = field.input.trim();
  if (trimmed === '') {
    return isRequired(column) ? t('lib.insertRow.required') : null;
  }
  const enums = enumValuesFor(column);
  if (enums.length > 0 && !enums.includes(field.input)) {
    return t('lib.insertRow.invalidValue');
  }
  const type = typeName(column);
  if (isBooleanType(type) && field.input !== 'true' && field.input !== 'false') {
    return t('lib.insertRow.invalidType');
  }
  if (isIntegerType(type) && !/^-?\d+$/.test(trimmed)) {
    return t('lib.insertRow.invalidType');
  }
  if (isDecimalType(type) && !Number.isFinite(Number(trimmed))) {
    return t('lib.insertRow.invalidType');
  }
  if (isJsonType(type)) {
    try {
      JSON.parse(field.input);
    } catch {
      return t('lib.insertRow.invalidType');
    }
  }
  return null;
}

export function validateFields(
  columns: ColumnDefinition[],
  fields: Record<string, InsertFieldState>,
  t: T = tEn
): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const column of columns) {
    const field = fields[column.name] ?? initialFieldState(column);
    const error = fieldError(column, field, t);
    if (error) errors[column.name] = error;
  }
  return errors;
}

function coerceValue(column: ColumnDefinition, input: string): unknown {
  const type = typeName(column);
  if (isBooleanType(type)) return input === 'true';
  if (isIntegerType(type)) return Number.parseInt(input, 10);
  if (isJsonType(type)) {
    try {
      return JSON.parse(input);
    } catch {
      return input;
    }
  }
  return input;
}

export function assignmentFromField(
  column: ColumnDefinition,
  field: InsertFieldState,
  dialect: DatabaseDialect,
): InsertSqlValue {
  switch (field.mode) {
    case 'default':
      return { kind: 'omit' };
    case 'null':
      return { kind: 'null' };
    case 'now':
      return { kind: 'expr', sql: moduleFor(dialect).currentTimestamp };
    case 'value':
      return { kind: 'literal', value: coerceValue(column, field.input) };
  }
}

function sqlLiteral(dialect: DatabaseDialect, value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return moduleFor(dialect).booleanLiteral(value);
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (typeof value === 'bigint') return String(value);
  if (typeof value === 'object') {
    return moduleFor(dialect).quoteLiteral(JSON.stringify(value));
  }
  return stringLiteral(dialect, String(value));
}

function formatAssignment(dialect: DatabaseDialect, value: InsertSqlValue): string | null {
  switch (value.kind) {
    case 'omit':
      return null;
    case 'null':
      return 'NULL';
    case 'expr':
      return value.sql;
    case 'literal':
      return sqlLiteral(dialect, value.value);
  }
}

export function buildInsertSql(
  table: TableSchema,
  fields: Record<string, InsertFieldState>,
  dialect: DatabaseDialect,
): string {
  const qualified = qualify(dialect, table.schema, table.name);
  const included: { column: string; sql: string }[] = [];
  for (const column of table.columns) {
    const field = fields[column.name] ?? initialFieldState(column);
    const formatted = formatAssignment(dialect, assignmentFromField(column, field, dialect));
    if (formatted === null) continue;
    included.push({ column: column.name, sql: formatted });
  }
  if (included.length === 0) {
    return `INSERT INTO ${qualified} ${moduleFor(dialect).emptyInsert};`;
  }
  const cols = included.map((entry) => ident(dialect, entry.column)).join(', ');
  const vals = included.map((entry) => entry.sql).join(', ');
  return `INSERT INTO ${qualified} (${cols}) VALUES (${vals});`;
}
