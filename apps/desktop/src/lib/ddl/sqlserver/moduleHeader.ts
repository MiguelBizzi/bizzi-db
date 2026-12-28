import { DIALECTS } from '@db/database';

const { quoteIdent, quoteLiteral } = DIALECTS.SQLServer;

export function renameSql(schema: string, name: string, newName: string): string {
  const old = `${quoteIdent(schema)}.${quoteIdent(name)}`;
  return `EXEC sp_rename ${quoteLiteral(old)}, ${quoteLiteral(newName)}, N'OBJECT';`;
}

/** Unlike a drop and create, keeps the object's triggers and description. Its permissions are still lost. */
export function transferSql(schema: string, name: string, newSchema: string): string {
  return `ALTER SCHEMA ${quoteIdent(newSchema)} TRANSFER OBJECT::${quoteIdent(schema)}.${quoteIdent(name)};`;
}

/** The index of the first character past `from` that is not whitespace or a comment. T-SQL block comments nest. */
export function skipGap(sql: string, from: number): number {
  let at = from;
  while (at < sql.length) {
    if (/\s/.test(sql[at])) {
      at += 1;
    } else if (sql.startsWith('--', at)) {
      const end = sql.indexOf('\n', at);
      at = end < 0 ? sql.length : end;
    } else if (sql.startsWith('/*', at)) {
      let depth = 1;
      at += 2;
      while (at < sql.length && depth > 0) {
        if (sql.startsWith('/*', at)) {
          depth += 1;
          at += 2;
        } else if (sql.startsWith('*/', at)) {
          depth -= 1;
          at += 2;
        } else {
          at += 1;
        }
      }
    } else {
      break;
    }
  }
  return at;
}

function leadingWords(sql: string, count: number): string[] {
  const words: string[] = [];
  let at = skipGap(sql, 0);
  // The server stores a semicolon in front of the statement as part of its text.
  while (sql[at] === ';') at = skipGap(sql, at + 1);
  while (words.length < count) {
    const start = skipGap(sql, at);
    at = start;
    while (at < sql.length && /\w/.test(sql[at])) at += 1;
    if (at === start) break;
    words.push(sql.slice(start, at).toUpperCase());
  }
  return words;
}

/**
 * Introspection cuts a view's or routine's header off its text, unless the
 * header has something the form cannot write back. A body never starts with one:
 * SQL Server only takes these statements first in a batch.
 */
export function startsWithModuleHeader(sql: string): boolean {
  return /^(CREATE|ALTER|CREATE OR ALTER) (VIEW|PROC|PROCEDURE|FUNCTION)\b/.test(leadingWords(sql, 4).join(' '));
}
