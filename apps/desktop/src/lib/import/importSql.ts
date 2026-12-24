import type { DatabaseDialect, TableSchema } from '../../types';
import { ident, moduleFor, qualify } from '../dialectQuote';
import type { InsertValue } from './convertCell';

export const ROWS_PER_INSERT = 500;
export const CHARS_PER_INSERT = 1_000_000;

/** Doubling a backslash and its line break leaves one of each on a dialect that reads them as a continuation. */
function textLiteral(dialect: DatabaseDialect, text: string): string {
  const { capabilities, quoteLiteral } = moduleFor(dialect);
  return quoteLiteral(
    capabilities.backslashContinuation ? text.replace(/\\(\r?\n)/g, '\\\\$1$1') : text
  );
}

function literal(dialect: DatabaseDialect, value: InsertValue): string {
  switch (value.k) {
    case 'default':
      return 'DEFAULT';
    case 'null':
      return 'NULL';
    case 'bool':
      return moduleFor(dialect).booleanLiteral(value.v);
    case 'text':
      return textLiteral(dialect, value.v);
    case 'hex':
      return moduleFor(dialect).byteaLiteral(value.v);
    case 'bits':
      return `B'${value.v}'`;
  }
}

export class InsertScriptBuilder {
  private readonly header: string;
  private readonly identityInsert: boolean;
  private readonly statements: string[] = [];
  private rows: string[] = [];
  private length = 0;

  constructor(
    table: TableSchema,
    columns: string[],
    private readonly dialect: DatabaseDialect
  ) {
    const names = columns.map((column) => ident(dialect, column)).join(', ');
    this.header = `INSERT INTO ${qualify(dialect, table.schema, table.name)} (${names}) VALUES\n`;
    this.identityInsert =
      moduleFor(dialect).capabilities.identityColumns &&
      table.columns.some((column) => column.identity != null && columns.includes(column.name));
  }

  add(row: InsertValue[]): void {
    const sql = `(${row.map((value) => literal(this.dialect, value)).join(', ')})`;
    const grown = this.length + ',\n'.length + sql.length;
    if (
      this.rows.length === ROWS_PER_INSERT ||
      (this.rows.length > 0 && grown + ';'.length > CHARS_PER_INSERT)
    ) {
      this.close();
    }
    this.length = this.rows.length > 0 ? grown : this.header.length + sql.length;
    this.rows.push(sql);
  }

  finish(): { statements: string[]; identityInsert: boolean } {
    this.close();
    return { statements: this.statements, identityInsert: this.identityInsert };
  }

  private close(): void {
    if (this.rows.length === 0) return;
    this.statements.push(`${this.header}${this.rows.join(',\n')};`);
    this.rows = [];
  }
}
