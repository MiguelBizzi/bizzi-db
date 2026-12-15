import { tEn, type T } from '../i18n';
import { SYSTEM_FORMAT } from './format';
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
    rowCount: number;
    rangeStart: number;
    rangeEnd: number;
    selectedCount: number;
  },
  t: T = tEn,
  systemFormat: Formatters = SYSTEM_FORMAT
): string {
  const selected = () =>
    t('lib.stats.footer.selected', { count: opts.selectedCount, selected: String(opts.selectedCount) });
  if (!Number.isFinite(opts.rowCount) || opts.rowCount < 0) {
    return opts.selectedCount > 0 ? selected() : '';
  }
  if (opts.rowCount === 0) return t('lib.stats.footer.noRows');
  const range = t('lib.stats.footer.range', {
    start: systemFormat.number(opts.rangeStart),
    end: systemFormat.number(opts.rangeEnd),
    total: systemFormat.number(opts.rowCount),
  });
  if (opts.selectedCount > 0) return `${range} (${selected()})`;
  return range;
}
