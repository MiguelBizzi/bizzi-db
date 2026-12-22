import { DIALECTS } from '@db/database';
import { tEn, type T } from '../../../i18n';
import type { TableSchema, ViewOption } from '../../../types';
import { qualifyTable as qualifyQuoted } from '../../schemaChange';
import type { DdlResult, ViewDraft } from '../types';

const { quoteIdent, quoteLiteral } = DIALECTS.PostgreSQL;
const qualifyTable = (schema: string, name: string) => qualifyQuoted(schema, name, quoteIdent);
const MAX_NAME_BYTES = 63;

export function emptyViewDraft(schema: string): ViewDraft {
  return {
    schema,
    name: '',
    materialized: false,
    definition: 'SELECT\n  \nFROM ',
    comment: '',
    withData: true,
    recreate: false,
  };
}

function cleanDefinition(sql: string): string {
  return sql.trim().replace(/;+\s*$/, '').trim();
}

function sameDefinition(a: string, b: string): boolean {
  const norm = (sql: string) => cleanDefinition(sql).replace(/\s+/g, ' ');
  return norm(a) === norm(b);
}

export function viewDraftFrom(view: TableSchema): ViewDraft {
  return {
    schema: view.schema,
    name: view.name,
    materialized: Boolean(view.isMaterialized),
    definition: cleanDefinition(view.viewSql ?? ''),
    comment: view.description ?? '',
    withData: true,
    recreate: false,
  };
}

export function validateView(draft: ViewDraft, t: T = tEn): string[] {
  const errors: string[] = [];
  const name = draft.name.trim();
  if (!name) errors.push(t('schema.ddl.nameRequired'));
  else if (new TextEncoder().encode(name).length > MAX_NAME_BYTES) {
    errors.push(t('schema.ddl.nameTooLong', { max: String(MAX_NAME_BYTES) }));
  }
  if (!draft.schema.trim()) errors.push(t('schema.ddl.schemaRequired'));
  if (!cleanDefinition(draft.definition)) errors.push(t('schema.ddl.definitionRequired'));
  return errors;
}

function word(materialized: boolean): string {
  return materialized ? 'MATERIALIZED VIEW' : 'VIEW';
}

function withClause(options: ViewOption[]): string {
  if (options.length === 0) return '';
  const list = options.map(({ name, value }) => {
    const key = /^[a-z_][a-z0-9_]*$/.test(name) ? name : quoteIdent(name);
    return `${key} = ${/^(true|false|\d+)$/.test(value) ? value : quoteLiteral(value)}`;
  });
  return ` WITH (${list.join(', ')})`;
}

function createStatement(
  draft: ViewDraft,
  options: ViewOption[],
  orReplace = false,
  schema = draft.schema,
  name = draft.name
) {
  const head = `CREATE ${orReplace ? 'OR REPLACE ' : ''}${word(draft.materialized)} ${qualifyTable(schema.trim(), name.trim())}${withClause(options)} AS`;
  const noData = draft.materialized && !draft.withData ? '\nWITH NO DATA' : '';
  return `${head}\n${cleanDefinition(draft.definition)}${noData};`;
}

function commentStatement(draft: ViewDraft): string {
  const value = draft.comment.trim() ? quoteLiteral(draft.comment.trim()) : 'NULL';
  return `COMMENT ON ${word(draft.materialized)} ${qualifyTable(draft.schema.trim(), draft.name.trim())} IS ${value};`;
}

function refuse(reason: string): DdlResult {
  return { ok: false, reason };
}

function createWith(draft: ViewDraft, options: ViewOption[], t: T): DdlResult {
  const errors = validateView(draft, t);
  if (errors.length > 0) return refuse(errors[0]);
  const statements = [createStatement(draft, options)];
  if (draft.comment.trim()) statements.push(commentStatement(draft));
  return { ok: true, mode: 'create', statements, transactional: true, warnings: [] };
}

export function createView(draft: ViewDraft, t: T = tEn): DdlResult {
  const options =
    draft.securityInvoker && !draft.materialized ? [{ name: 'security_invoker', value: 'true' }] : [];
  return createWith(draft, options, t);
}

export function copyView(view: TableSchema, t: T = tEn): DdlResult {
  return createWith(viewDraftFrom(view), view.viewOptions ?? [], t);
}

/**
 * A plain view's SELECT changes with CREATE OR REPLACE, which only accepts
 * new columns at the end; a materialized view has no OR REPLACE and is rebuilt.
 */
export function planViewChange(view: TableSchema, draft: ViewDraft, t: T = tEn): DdlResult {
  const errors = validateView(draft, t);
  if (errors.length > 0) return refuse(errors[0]);
  const before = viewDraftFrom(view);
  const materialized = before.materialized;
  const target = { ...draft, materialized };
  const kind = word(materialized);
  const oldName = qualifyTable(view.schema, view.name);
  const newName = draft.name.trim();
  const newSchema = draft.schema.trim();
  // A replaced or recreated view keeps only the options the new statement names.
  const options = view.viewOptions ?? [];
  const definitionChanged = !sameDefinition(before.definition, draft.definition);
  const commentChanged = before.comment.trim() !== draft.comment.trim();

  if (definitionChanged && (materialized || draft.recreate)) {
    const statements = [`DROP ${kind} ${oldName};`, createStatement(target, options)];
    if (draft.comment.trim()) statements.push(commentStatement(target));
    return {
      ok: true,
      mode: 'recreate',
      statements,
      transactional: true,
      warnings: [
        materialized
          ? t('schema.ddl.view.recreateMaterialized')
          : t('schema.ddl.view.recreatePlain'),
        t('schema.ddl.view.dropFails'),
      ],
    };
  }

  const statements: string[] = [];
  const warnings: string[] = [];
  if (definitionChanged) {
    statements.push(createStatement(target, options, true, view.schema, view.name));
    warnings.push(t('schema.ddl.view.replaceKeepsColumns'));
  }
  if (newName !== view.name) statements.push(`ALTER ${kind} ${oldName} RENAME TO ${quoteIdent(newName)};`);
  if (newSchema !== view.schema) {
    statements.push(`ALTER ${kind} ${qualifyTable(view.schema, newName)} SET SCHEMA ${quoteIdent(newSchema)};`);
  }
  if (commentChanged) statements.push(commentStatement(target));
  return {
    ok: true,
    mode: statements.length === 0 ? 'none' : definitionChanged ? 'replace' : 'alter',
    statements,
    transactional: true,
    warnings,
  };
}

export function dropView(view: TableSchema): DdlResult {
  return {
    ok: true,
    mode: 'drop',
    statements: [`DROP ${word(Boolean(view.isMaterialized))} ${qualifyTable(view.schema, view.name)};`],
    transactional: true,
    warnings: [],
  };
}
