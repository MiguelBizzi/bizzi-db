import { DIALECTS } from '@db/database';
import { tEn, type T } from '../../../i18n';
import type { RoutineDefinition, RoutineKind } from '../../../types';
import { qualifyTable as qualifyQuoted } from '../../schemaChange';
import type { DdlResult, RoutineDraft } from '../types';

const { quoteIdent, quoteLiteral } = DIALECTS.MySQL;
const qualify = (schema: string, name: string) => qualifyQuoted(schema, name, quoteIdent);
const caps = DIALECTS.MySQL.objects.routines;

export function emptyRoutineDraft(schema: string, kind: RoutineKind): RoutineDraft {
  return {
    schema,
    name: '',
    kind,
    parameters: [],
    returns: { kind: 'type', type: 'INT', setOf: false },
    language: caps.defaultLanguage,
    body: kind === 'function' ? 'RETURN NULL' : 'BEGIN\n  \nEND',
    volatility: 'volatile',
    strict: false,
    securityDefiner: false,
    parallel: '',
    leakproof: false,
    cost: '',
    rows: '',
    comment: '',
    dataAccess: kind === 'function' ? 'READS SQL DATA' : 'MODIFIES SQL DATA',
  };
}

export function routineDraftFrom(routine: RoutineDefinition, body: string): RoutineDraft {
  return {
    ...emptyRoutineDraft(routine.schema, routine.kind),
    name: routine.name,
    parameters: routine.parameters.map((param) => ({
      mode: param.mode === 'out' || param.mode === 'inout' ? param.mode : 'in',
      name: param.name,
      dataType: param.dataType,
      default: param.default ?? '',
    })),
    returns: { kind: 'type', type: routine.returnType ?? 'INT', setOf: false },
    body,
    volatility: routine.volatility === 'immutable' ? 'immutable' : 'volatile',
    securityDefiner: routine.securityDefiner,
    comment: routine.comment ?? '',
    dataAccess: dataAccessOf(routine.dataAccess, routine.kind),
  };
}

function dataAccessOf(
  value: string | undefined,
  kind: RoutineDraft['kind'],
): RoutineDraft['dataAccess'] {
  if (
    value === 'CONTAINS SQL' ||
    value === 'NO SQL' ||
    value === 'READS SQL DATA' ||
    value === 'MODIFIES SQL DATA'
  ) {
    return value;
  }
  return kind === 'function' ? 'READS SQL DATA' : 'MODIFIES SQL DATA';
}

function binlogWarning(draft: RoutineDraft, t: T): string | undefined {
  if (draft.kind !== 'function' || draft.volatility === 'immutable') return undefined;
  if (draft.dataAccess === 'NO SQL' || draft.dataAccess === 'READS SQL DATA') return undefined;
  return t('schema.ddl.routine.binlog');
}

export function validateRoutine(draft: RoutineDraft, t: T = tEn): string[] {
  const errors: string[] = [];
  if (!draft.name.trim()) errors.push(t('schema.ddl.nameRequired'));
  if (!draft.schema.trim()) errors.push(t('schema.ddl.schemaRequired'));
  if (draft.kind === 'function' && (draft.returns.kind !== 'type' || !draft.returns.type.trim())) {
    errors.push(t('schema.ddl.functionNeedsReturn'));
  }
  if (!draft.body.trim()) errors.push(t('schema.ddl.bodyRequired'));
  if (draft.kind === 'function' && draft.parameters.some((param) => param.mode !== 'in')) {
    errors.push(t('schema.ddl.routine.inOnly'));
  }
  if (draft.language.trim().toUpperCase() !== 'SQL') errors.push(t('schema.ddl.routine.mysqlSql'));
  return errors;
}

function paramSql(draft: RoutineDraft): string {
  return draft.parameters
    .map((param) => {
      const mode = draft.kind === 'procedure' ? `${param.mode.toUpperCase()} ` : '';
      return `${mode}${quoteIdent(param.name.trim())} ${param.dataType.trim()}`;
    })
    .join(', ');
}

function characteristics(draft: RoutineDraft): string {
  const parts: string[] = [];
  if (draft.kind === 'function' && draft.volatility === 'immutable') parts.push('DETERMINISTIC');
  if (draft.dataAccess) parts.push(draft.dataAccess);
  parts.push(draft.securityDefiner ? 'SQL SECURITY DEFINER' : 'SQL SECURITY INVOKER');
  if (draft.comment.trim()) parts.push(`COMMENT ${quoteLiteral(draft.comment.trim())}`);
  return parts.join('\n');
}

function tempRoutineName(name: string): string {
  const suffix = '__bnew';
  const room = 64 - suffix.length;
  const base = name.length > room ? name.slice(0, room) : name;
  return `${base}${suffix}`;
}

function createStatement(draft: RoutineDraft, name = draft.name.trim()): string {
  const qualified = qualify(draft.schema.trim(), name);
  const params = paramSql(draft);
  const header =
    draft.kind === 'function'
      ? `CREATE FUNCTION ${qualified} (${params})\nRETURNS ${draft.returns.kind === 'type' ? draft.returns.type.trim() : 'INT'}`
      : `CREATE PROCEDURE ${qualified} (${params})`;
  return `${header}\n${characteristics(draft)}\n${draft.body.trim()}`;
}

export function createRoutine(draft: RoutineDraft, t: T = tEn): DdlResult {
  const errors = validateRoutine(draft, t);
  if (errors.length > 0) return { ok: false, reason: errors[0] };
  const statement = createStatement(draft);
  const warning = binlogWarning(draft, t);
  return {
    ok: true,
    mode: 'create',
    statements: [`DELIMITER $$\n${statement}$$\nDELIMITER ;`],
    transactional: false,
    warnings: warning ? [warning] : [],
  };
}

export function planRoutineChange(
  original: RoutineDefinition,
  body: string,
  draft: RoutineDraft,
  t: T = tEn
): DdlResult {
  const errors = validateRoutine(draft, t);
  if (errors.length > 0) return { ok: false, reason: errors[0] };
  if (createStatement(draft) === createStatement(routineDraftFrom(original, body))) {
    return { ok: true, mode: 'none', statements: [], transactional: true, warnings: [] };
  }
  const kind = original.kind === 'procedure' ? 'PROCEDURE' : 'FUNCTION';
  const temp = tempRoutineName(original.name);
  const probe = createStatement(draft, temp);
  const drop = `DROP ${kind} IF EXISTS ${qualify(original.schema, original.name)}`;
  const statement = createStatement(draft);
  const dropTemp = `DROP ${kind} IF EXISTS ${qualify(original.schema, temp)}`;
  const warning = binlogWarning(draft, t);
  const notAtomic = t('schema.ddl.routine.notAtomic');
  return {
    ok: true,
    mode: 'recreate',
    statements: [`DELIMITER $$\n${probe}$$\n${drop}$$\n${statement}$$\n${dropTemp}$$\nDELIMITER ;`],
    transactional: false,
    warnings: warning ? [notAtomic, warning] : [notAtomic],
  };
}

export function dropRoutine(routine: RoutineDefinition, t: T = tEn): DdlResult {
  const kind = routine.kind === 'procedure' ? 'PROCEDURE' : 'FUNCTION';
  return {
    ok: true,
    mode: 'drop',
    statements: [`DROP ${kind} IF EXISTS ${qualify(routine.schema, routine.name)};`],
    transactional: false,
    warnings: [t('schema.ddl.mysqlCommits')],
  };
}
