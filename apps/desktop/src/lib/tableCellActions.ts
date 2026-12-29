import { tEn, type T } from '../i18n';
import { knownRowCount, SYSTEM_FORMAT } from './format';
import type { Formatters } from '@db/i18n';
import type { ColumnDefinition, FilterClause } from '../types';
import type { CellCodec } from './cellCodec';
import { hasDefault, isDecimalType, isIntegerType, isNullable } from './insertRow';
import { isSetColumnDefault } from './pendingChanges';

export type CellFilterOp = 'equals' | 'notEquals' | 'contains' | 'gt' | 'lt';

export interface SetAsContext {
  isView: boolean;
  isPendingDelete: boolean;
}

function cellIsNull(value: unknown): boolean {
  return value === null || value === undefined;
}

export function cellClipboardText(value: unknown): string {
  if (cellIsNull(value) || isSetColumnDefault(value)) return '';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

export function truncateLabel(text: string, max = 32): string {
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(1, max - 1))}…`;
}

export function stringifyFilterValue(value: unknown): string {
  if (cellIsNull(value)) return '';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

export function filterFromCell(
  column: string,
  op: CellFilterOp,
  value: unknown,
  id?: string,
  codec: Pick<CellCodec, 'filterText' | 'isNull'> = { filterText: stringifyFilterValue, isNull: cellIsNull }
): FilterClause {
  const base: FilterClause = {
    id: id ?? `f_${Date.now()}`,
    column,
    operator: '=',
    value: codec.filterText(value),
    enabled: true,
  };

  if (op === 'equals' && codec.isNull(value)) {
    return { ...base, operator: 'IS NULL', value: '' };
  }
  if (op === 'notEquals' && codec.isNull(value)) {
    return { ...base, operator: 'IS NOT NULL', value: '' };
  }

  switch (op) {
    case 'equals':
      return { ...base, operator: '=' };
    case 'notEquals':
      return { ...base, operator: '!=' };
    case 'contains':
      return { ...base, operator: 'LIKE' };
    case 'gt':
      return { ...base, operator: '>' };
    case 'lt':
      return { ...base, operator: '<' };
  }
}

/** The cell menu's filter entries. A staged DEFAULT has no value until the server gives it one, so none applies. */
export function cellFilterChoices(
  value: unknown,
  column: ColumnDefinition,
  codec: Pick<CellCodec, 'isNull' | 'isNumeric'>
): { op: CellFilterOp; disabled: boolean }[] {
  const noValue = isSetColumnDefault(value);
  const ops: CellFilterOp[] = ['equals', 'notEquals', 'contains'];
  if (codec.isNumeric(value, column)) ops.push('gt', 'lt');
  return ops.map((op) => ({ op, disabled: noValue || (op === 'contains' && codec.isNull(value)) }));
}

/** The quoted value shown beside the cell menu's filter entries. */
export function cellFilterHint(
  value: unknown,
  codec: Pick<CellCodec, 'isNull' | 'clipboardText'>
): string {
  if (codec.isNull(value)) return 'NULL';
  if (isSetColumnDefault(value)) return 'DEFAULT';
  const text = typeof value === 'object' ? codec.clipboardText(value) : String(value);
  return `"${truncateLabel(text)}"`;
}

export function isNumericColumn(column: ColumnDefinition): boolean {
  return isIntegerType(column.type) || isDecimalType(column.type);
}

export function numericFilterOps(column: ColumnDefinition): Array<'gt' | 'lt'> {
  return isNumericColumn(column) ? ['gt', 'lt'] : [];
}

export function canMutateCell(ctx: SetAsContext): boolean {
  return !ctx.isView && !ctx.isPendingDelete;
}

export function canSetEmpty(ctx: SetAsContext): boolean {
  return canMutateCell(ctx);
}

export function canSetNull(column: ColumnDefinition, ctx: SetAsContext): boolean {
  return canMutateCell(ctx) && isNullable(column);
}

export function canSetDefault(column: ColumnDefinition, ctx: SetAsContext): boolean {
  return canMutateCell(ctx) && hasDefault(column);
}

export function tableFooterRange(
  opts: {
    /** null or negative when the end is not known. */
    rowCount: number | null;
    rangeStart: number;
    rangeEnd: number;
    selectedCount: number;
    emptyPage?: boolean;
  },
  t: T = tEn,
  systemFormat: Formatters = SYSTEM_FORMAT
): string {
  const selected = () =>
    t('lib.stats.footer.selected', { count: opts.selectedCount, selected: String(opts.selectedCount) });
  const total = knownRowCount(opts.rowCount ?? NaN);
  if (total === 0) return t('lib.stats.footer.noRows');
  if (opts.emptyPage) return t('lib.stats.footer.emptyPage');
  if (total === null && opts.rangeEnd < opts.rangeStart) {
    return opts.selectedCount > 0 ? selected() : '';
  }
  const start = systemFormat.number(opts.rangeStart);
  const end = systemFormat.number(opts.rangeEnd);
  const range =
    total === null
      ? t('lib.stats.footer.rangeOnly', { start, end })
      : t('lib.stats.footer.range', { start, end, total: systemFormat.number(total) });
  if (opts.selectedCount > 0) return `${range} (${selected()})`;
  return range;
}
