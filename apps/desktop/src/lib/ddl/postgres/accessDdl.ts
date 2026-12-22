import { DIALECTS } from '@db/database';
import { qualifyTable, type TableRef } from '../../schemaChange';

const { quoteIdent } = DIALECTS.PostgreSQL;
const qualify = (table: TableRef) => qualifyTable(table.schema, table.name, quoteIdent);

export function setRowSecurity(table: TableRef, enabled: boolean): string {
  return `ALTER TABLE ${qualify(table)} ${enabled ? 'ENABLE' : 'DISABLE'} ROW LEVEL SECURITY;`;
}

export function dropPolicy(table: TableRef, policy: string): string {
  return `DROP POLICY ${quoteIdent(policy)} ON ${qualify(table)};`;
}

export function policyTemplate(table: TableRef): string {
  return `CREATE POLICY "policy_name" ON ${qualify(table)} FOR SELECT TO authenticated USING (true);`;
}

export function setPublished(publication: string, table: TableRef, published: boolean): string {
  const change = published ? 'ADD' : 'DROP';
  return `ALTER PUBLICATION ${quoteIdent(publication)} ${change} TABLE ${qualify(table)};`;
}
