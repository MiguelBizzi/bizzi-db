import { DIALECTS } from '@db/database';
import { tEn, type T } from '../../../i18n';
import type { TableSchema } from '../../../types';
import { qualifyTable as qualifyQuoted } from '../../schemaChange';
import type { DdlResult, ViewDraft } from '../types';
import { startsWithModuleHeader } from './moduleHeader';

const { quoteIdent, quoteLiteral } = DIALECTS.SQLServer;
const qualify = (schema: string, name: string) => qualifyQuoted(schema, name, quoteIdent);

export function emptyViewDraft(schema: string): ViewDraft {
  return {
    schema,
    name: '',
    materialized: false,
    definition: 'SELECT\n  \nFROM ',
    comment: '',
    withData: true,
    recreate: false,
    checkOption: false,
  };
}

function clean(sql: string): string {
  return sql.trim().replace(/;+\s*$/, '').trim();
}

export function viewDraftFrom(view: TableSchema): ViewDraft {
  return {
    ...emptyViewDraft(view.schema),
    name: view.name,
    definition: clean(view.viewSql ?? ''),
  };
}

export function validateView(draft: ViewDraft, t: T = tEn): string[] {
  const errors: string[] = [];
  if (!draft.name.trim()) errors.push(t('schema.ddl.nameRequired'));
  if (!draft.schema.trim()) errors.push(t('schema.ddl.schemaRequired'));
  if (!clean(draft.definition)) errors.push(t('schema.ddl.definitionRequired'));
  if (draft.materialized) errors.push(t('schema.ddl.view.indexedViews'));
  return errors;
}

function createStatement(draft: ViewDraft, verb = 'CREATE OR ALTER'): string {
  return `${verb} VIEW ${qualify(draft.schema.trim(), draft.name.trim())}\nAS\n${clean(draft.definition)};`;
}

export function createView(draft: ViewDraft, t: T = tEn): DdlResult {
  const errors = validateView(draft, t);
  if (errors.length > 0) return { ok: false, reason: errors[0] };
  return { ok: true, mode: 'create', statements: [createStatement(draft)], transactional: true, warnings: [] };
}

/** The server hides the definition of an encrypted view, so without one the options are unknown. */
function keepsHeader(view: TableSchema): boolean {
  return Boolean(view.viewSql) && !startsWithModuleHeader(view.viewSql ?? '');
}

export function copyView(view: TableSchema, t: T = tEn): DdlResult {
  if (!keepsHeader(view)) return { ok: false, reason: t('schema.ddl.view.optionsNotKept') };
  return createView(viewDraftFrom(view), t);
}

export function planViewChange(view: TableSchema, draft: ViewDraft, t: T = tEn): DdlResult {
  const errors = validateView(draft, t);
  if (errors.length > 0) return { ok: false, reason: errors[0] };
  const moved = draft.schema.trim() !== view.schema;
  const redefined = clean(draft.definition) !== clean(view.viewSql ?? '');
  if ((moved || redefined) && !keepsHeader(view)) {
    return { ok: false, reason: t('schema.ddl.view.optionsNotKept') };
  }
  if (moved) {
    // sp_rename stays in the current schema. CREATE, so an object already there is not overwritten.
    return {
      ok: true,
      mode: 'recreate',
      statements: [`DROP VIEW ${qualify(view.schema, view.name)};`, createStatement(draft, 'CREATE')],
      transactional: true,
      warnings: [t('schema.ddl.view.moveDropsGrants')],
    };
  }
  const statements: string[] = [];
  const renamed = draft.name.trim() !== view.name;
  if (!renamed && !redefined) {
    return { ok: true, mode: 'none', statements: [], transactional: true, warnings: [] };
  }
  if (renamed && !redefined) {
    const old = `${quoteIdent(view.schema)}.${quoteIdent(view.name)}`;
    statements.push(
      `EXEC sp_rename ${quoteLiteral(old)}, ${quoteLiteral(draft.name.trim())}, N'OBJECT';`,
    );
    return { ok: true, mode: 'alter', statements, transactional: true, warnings: [] };
  }
  statements.push(createStatement({ ...draft, schema: view.schema, name: view.name }));
  if (renamed) {
    const old = `${quoteIdent(view.schema)}.${quoteIdent(view.name)}`;
    statements.push(`EXEC sp_rename ${quoteLiteral(old)}, ${quoteLiteral(draft.name.trim())}, N'OBJECT';`);
  }
  return { ok: true, mode: 'replace', statements, transactional: true, warnings: [] };
}

export function dropView(view: TableSchema): DdlResult {
  return {
    ok: true,
    mode: 'drop',
    statements: [`DROP VIEW ${qualify(view.schema, view.name)};`],
    transactional: true,
    warnings: [],
  };
}
