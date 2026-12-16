import type { Paradigm } from '@db/shared';
import { tEn, type T } from '../i18n';

export interface WorkspaceCopy {
  open: string;
  query: string;
  insert: string;
  insertTitle: string;
  title: string;
  closeLabel: string;
  insertFailed: string;
  insertHint: string;
  subtitle: string;
  searchPlaceholder: string;
  refresh: string;
}

export function workspaceCopy(paradigm: Paradigm, t: T = tEn): WorkspaceCopy {
  const scope = paradigm === 'document' ? 'document' : 'relational';
  return {
    open: t(`lib.workspace.${scope}.open`),
    query: t(`lib.workspace.${scope}.query`),
    insert: t(`lib.workspace.${scope}.insert`),
    insertTitle: t(`lib.workspace.${scope}.insertTitle`),
    title: t(`lib.workspace.${scope}.title`),
    closeLabel: t(`lib.workspace.${scope}.closeLabel`),
    insertFailed: t(`lib.workspace.${scope}.insertFailed`),
    insertHint: t(`lib.workspace.${scope}.insertHint`),
    subtitle: t(`lib.workspace.${scope}.subtitle`),
    searchPlaceholder: t(`lib.workspace.${scope}.searchPlaceholder`),
    refresh: t(`lib.workspace.${scope}.refresh`),
  };
}
