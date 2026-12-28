import { dialectModule, documentEngine } from '@db/database';
import type { DatabaseDialect } from '../types';
import { sqlTokens } from './sqlTokens';

export function moduleFor(dialect: DatabaseDialect) {
  const meta = dialectModule(dialect);
  if (!meta) throw new Error(`${dialect} is not supported`);
  return meta;
}

/** Document engines quote too, so the grid's filter text can name dotted or odd field paths. */
export function ident(dialect: DatabaseDialect, name: string): string {
  const documents = dialectModule(dialect) ? undefined : documentEngine(dialect);
  return documents ? documents.quoteIdent(name) : moduleFor(dialect).quoteIdent(name);
}

export function qualify(dialect: DatabaseDialect, schema: string, name: string): string {
  return schema ? `${ident(dialect, schema)}.${ident(dialect, name)}` : ident(dialect, name);
}

/** An ORDER BY inside parentheses belongs to a subquery or an OVER clause. */
function hasOwnOrderBy(sql: string): boolean {
  const tokens = sqlTokens(sql) ?? [];
  let depth = 0;
  return tokens.some(({ text }, index) => {
    if (text === '(') depth += 1;
    else if (text === ')') depth -= 1;
    return depth === 0 && text.toLowerCase() === 'order' && tokens[index + 1]?.text.toLowerCase() === 'by';
  });
}

export function pagedSql(dialect: DatabaseDialect, sql: string, limit: number, offset: number): string {
  const meta = moduleFor(dialect);
  const page = meta.limitClause(limit, offset);
  const order = meta.pagingRequiresOrder && !hasOwnOrderBy(sql) ? ' ORDER BY (SELECT NULL)' : '';
  return `${sql}${order} ${page}`;
}

export function wrapTransaction(dialect: DatabaseDialect, body: string): string {
  const tx = moduleFor(dialect).transaction;
  return `${tx.begin}\n${body}\n${tx.commit}`;
}

/** A text value, or `X'..'` / `'\\x..'` when the cell is hex from a binary column. */
export function stringLiteral(dialect: DatabaseDialect, text: string): string {
  const hex = /^\\x([0-9A-Fa-f]+)$/.exec(text);
  if (hex) return moduleFor(dialect).byteaLiteral(hex[1]);
  return moduleFor(dialect).quoteLiteral(text);
}
