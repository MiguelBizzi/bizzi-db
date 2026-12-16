import { createFormatters, type Formatters } from '@db/i18n';
import { tEn, type T } from '../i18n';

/** Counts printed the way `toLocaleString()` did: English follows the system locale. */
export const SYSTEM_FORMAT: Formatters = createFormatters('en', { englishUsesSystem: true });

const SIZE_DIGITS = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

export function formatSizeMb(sizeMb: number, format?: Formatters): string {
  const value = Number.isFinite(sizeMb) ? sizeMb : 0;
  const text = format ? format.number(value, SIZE_DIGITS) : value.toLocaleString('en-US', SIZE_DIGITS);
  return `${text} MB`;
}

export function knownRowCount(rowCount: number): number | null {
  if (!Number.isFinite(rowCount) || rowCount < 0) return null;
  return rowCount;
}

export function knownSizeMb(sizeMb: number, isView = false): number | null {
  if (!Number.isFinite(sizeMb) || sizeMb < 0) return null;
  if (isView && sizeMb === 0) return null;
  return sizeMb;
}

export function rowCountLabel(count: number, t: T, format: Formatters): string {
  return t('lib.stats.rows', { count, amount: format.number(count) });
}

export function tableStatParts(
  table: {
    rowCount: number;
    sizeMb: number;
    isView?: boolean;
  },
  t: T = tEn,
  format?: Formatters,
  systemFormat: Formatters = SYSTEM_FORMAT
): string[] {
  const parts: string[] = [];
  const rows = knownRowCount(table.rowCount);
  if (rows !== null) {
    parts.push(rowCountLabel(rows, t, systemFormat));
  }
  const size = knownSizeMb(table.sizeMb, Boolean(table.isView));
  if (size !== null) parts.push(formatSizeMb(size, format));
  return parts;
}
