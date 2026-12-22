import { tEn, type T } from '../../../i18n';
import type { TableSchema } from '../../../types';
import type { DdlResult, ViewDraft } from '../types';
import * as views from './viewDdl';

const SECURITY_INVOKER_VERSION = 150000;

function warned(result: DdlResult, warning: string): DdlResult {
  return result.ok ? { ...result, warnings: [...result.warnings, warning] } : result;
}

export function emptyViewDraft(schema: string, serverVersionNum?: number): ViewDraft {
  const draft = views.emptyViewDraft(schema);
  const supported = (serverVersionNum ?? 0) >= SECURITY_INVOKER_VERSION;
  return supported ? { ...draft, securityInvoker: true } : draft;
}

export function createView(draft: ViewDraft, t: T = tEn): DdlResult {
  const result = views.createView(draft, t);
  if (draft.materialized) return warned(result, t('schema.ddl.view.materializedSkipsRowSecurity'));
  return draft.securityInvoker ? result : warned(result, t('schema.ddl.view.ownerSkipsRowSecurity'));
}

export function planViewChange(view: TableSchema, draft: ViewDraft, t: T = tEn): DdlResult {
  const result = views.planViewChange(view, draft, t);
  const replaces = result.ok && (result.mode === 'replace' || result.mode === 'recreate');
  return replaces && !view.viewOptions ? warned(result, t('schema.ddl.view.optionsUnknown')) : result;
}

export function copyView(view: TableSchema, t: T = tEn): DdlResult {
  const result = views.copyView(view, t);
  return view.viewOptions ? result : warned(result, t('schema.ddl.view.copyOptionsUnknown'));
}
