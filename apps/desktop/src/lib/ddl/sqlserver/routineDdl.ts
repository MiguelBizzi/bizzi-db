import { DIALECTS } from '@db/database';
import { tEn, type T } from '../../../i18n';
import type { RoutineDefinition, RoutineKind } from '../../../types';
import { qualifyTable as qualifyQuoted } from '../../schemaChange';
import type { DdlResult, RoutineDraft } from '../types';
import { skipGap, startsWithModuleHeader } from './moduleHeader';

const { quoteIdent, quoteLiteral } = DIALECTS.SQLServer;
const qualify = (schema: string, name: string) => qualifyQuoted(schema, name, quoteIdent);
const caps = DIALECTS.SQLServer.objects.routines;

export function emptyRoutineDraft(schema: string, kind: RoutineKind): RoutineDraft {
  return {
    schema,
    name: '',
    kind,
    parameters: [],
    returns: { kind: 'type', type: 'int', setOf: false },
    language: caps.defaultLanguage,
    body: kind === 'function' ? 'RETURN NULL' : 'SELECT 1',
    volatility: 'volatile',
    strict: false,
    securityDefiner: false,
    parallel: '',
    leakproof: false,
    cost: '',
    rows: '',
    comment: '',
  };
}

export function routineDraftFrom(routine: RoutineDefinition, body: string): RoutineDraft {
  return {
    ...emptyRoutineDraft(routine.schema, routine.kind),
    name: routine.name,
    parameters: routine.parameters.map((param) => ({
      mode: param.mode === 'inout' ? 'inout' : param.mode === 'out' ? 'out' : 'in',
      name: param.name.replace(/^@/, ''),
      dataType: param.dataType,
      default: param.default ?? '',
    })),
    returns: { kind: 'type', type: routine.returnType ?? 'int', setOf: routine.returnsSet },
    body,
    securityDefiner: routine.securityDefiner,
    comment: routine.comment ?? '',
  };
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
    errors.push(t('schema.ddl.routine.inputOnly'));
  }
  if (draft.language.trim().toUpperCase() !== 'T-SQL') errors.push(t('schema.ddl.routine.tsqlOnly'));
  return errors;
}

function paramSql(draft: RoutineDraft): string {
  return draft.parameters
    .map((param) => {
      const output =
        draft.kind === 'procedure' && (param.mode === 'out' || param.mode === 'inout')
          ? ' OUTPUT'
          : '';
      const fallback = param.default.trim() ? ` = ${param.default.trim()}` : '';
      return `@${param.name.trim().replace(/^@/, '')} ${param.dataType.trim()}${fallback}${output}`;
    })
    .join(', ');
}

function bodySql(body: string): string {
  const trimmed = body.trim().replace(/;+\s*$/, '');
  // A function's last statement must be RETURN, so its own block cannot go inside another one.
  if (/^begin\b/i.test(trimmed.slice(skipGap(trimmed, 0)))) return trimmed;
  return `BEGIN\n${trimmed}\nEND`;
}

function createStatement(draft: RoutineDraft, verb = 'CREATE OR ALTER'): string {
  const qualified = qualify(draft.schema.trim(), draft.name.trim());
  const params = paramSql(draft);
  const executeAs = draft.securityDefiner ? '\nWITH EXECUTE AS OWNER' : '';
  if (draft.kind === 'procedure') {
    const list = params ? `\n  ${params}` : '';
    return `${verb} PROCEDURE ${qualified}${list}${executeAs}\nAS\n${bodySql(draft.body)}`;
  }
  const returns = draft.returns.kind === 'type' ? draft.returns.type.trim() : 'int';
  return `${verb} FUNCTION ${qualified}(${params})\nRETURNS ${returns}${executeAs}\nAS\n${bodySql(draft.body)}`;
}

function dropSql(routine: RoutineDefinition): string {
  const kind = routine.kind === 'procedure' ? 'PROCEDURE' : 'FUNCTION';
  return `DROP ${kind} ${qualify(routine.schema, routine.name)};`;
}

export function createRoutine(draft: RoutineDraft, t: T = tEn): DdlResult {
  const errors = validateRoutine(draft, t);
  if (errors.length > 0) return { ok: false, reason: errors[0] };
  return { ok: true, mode: 'create', statements: [createStatement(draft)], transactional: true, warnings: [] };
}

export function planRoutineChange(
  original: RoutineDefinition,
  body: string,
  draft: RoutineDraft,
  t: T = tEn
): DdlResult {
  const errors = validateRoutine(draft, t);
  if (errors.length > 0) return { ok: false, reason: errors[0] };
  const current = createStatement(routineDraftFrom(original, body));
  if (createStatement(draft) === current) {
    return { ok: true, mode: 'none', statements: [], transactional: true, warnings: [] };
  }
  const old = `${quoteIdent(original.schema)}.${quoteIdent(original.name)}`;
  const rename = `EXEC sp_rename ${quoteLiteral(old)}, ${quoteLiteral(draft.name.trim())}, N'OBJECT';`;
  if (startsWithModuleHeader(body)) {
    if (createStatement({ ...draft, name: original.name }) !== current) {
      return { ok: false, reason: t('schema.ddl.routine.optionsNotKept') };
    }
    return { ok: true, mode: 'alter', statements: [rename], transactional: true, warnings: [] };
  }
  if (draft.schema.trim() !== original.schema) {
    // sp_rename stays in the current schema. CREATE, so an object already there is not overwritten.
    return {
      ok: true,
      mode: 'recreate',
      statements: [dropSql(original), createStatement(draft, 'CREATE')],
      transactional: true,
      warnings: [t('schema.ddl.routine.moveDropsGrants')],
    };
  }
  const statements = [createStatement(draft)];
  if (draft.name.trim() !== original.name) statements.unshift(rename);
  return { ok: true, mode: 'alter', statements, transactional: true, warnings: [] };
}

export function dropRoutine(routine: RoutineDefinition): DdlResult {
  return {
    ok: true,
    mode: 'drop',
    statements: [dropSql(routine)],
    transactional: true,
    warnings: [],
  };
}
