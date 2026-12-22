import { tEn, type T } from '../i18n';
import type { DatabaseDialect } from '../types';
import { moduleFor, pagedSql, qualify } from './dialectQuote';

export function qualifyTableSql(
  schema: string | undefined,
  name: string,
  dialect: DatabaseDialect,
): string {
  return qualify(dialect, schema ?? '', name);
}

export function defaultQuerySql(
  table: { schema: string; name: string } | undefined,
  dialect: DatabaseDialect,
): string {
  const meta = moduleFor(dialect);
  if (!table?.name) return meta.emptyEditorSql;
  return `${pagedSql(dialect, `SELECT * FROM ${qualifyTableSql(table.schema, table.name, dialect)}`, 50, 0)};`;
}

export function newQuerySql(
  tables: { schema: string; name: string; managed?: boolean }[],
  dialect: DatabaseDialect,
): string {
  return defaultQuerySql(tables.find((table) => !table.managed), dialect);
}

export function nextUntitledQueryTitle(existingTitles: string[], t: T = tEn): string {
  const used = new Set(existingTitles);
  const first = t('lib.query.untitled');
  if (!used.has(first)) return first;
  let n = 2;
  while (used.has(t('lib.query.untitledNumbered', { number: String(n) }))) n += 1;
  return t('lib.query.untitledNumbered', { number: String(n) });
}

export function queryErrorText(error: string | undefined, t: T = tEn): string {
  const trimmed = error?.trim();
  return trimmed || t('errors.query.noMessage');
}

export function resultTabLabel(index: number, t: T = tEn): string {
  return t('lib.query.resultTab', { number: String(index + 1) });
}
