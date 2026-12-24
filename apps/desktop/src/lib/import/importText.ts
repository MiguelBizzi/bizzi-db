import type { ImportFormat } from '@db/shared';
import type { T } from '../../i18n';
import type { FileError } from './importSession';
import type { RowIssue } from './scanImport';

export function issueMessage(issue: RowIssue['issue'], t: T): string {
  return typeof issue === 'string' ? t(`import.issues.${issue}`) : issue.message;
}

/** How the error list says where: JSON records can share a line, and most often have one each. */
export function issuePlaces(format: ImportFormat, issues: RowIssue[]): { record: boolean; line: boolean } {
  if (format === 'csv') return { record: false, line: true };
  return { record: true, line: issues.some(({ row, line }) => line !== 1 && line !== row + 1) };
}

export function fileErrorMessage(error: FileError, t: T): string {
  if ('message' in error) return error.message;
  const { code, line } = error;
  switch (code) {
    case 'unclosedQuote':
      return t('import.fileErrors.unclosedQuote', { line: String(line ?? 1) });
    case 'syntax':
    case 'notObject':
      return line === undefined
        ? t(`import.fileErrors.${code}`)
        : t(`import.fileErrors.${code}At`, { line: String(line) });
    default:
      return t(`import.fileErrors.${code}`);
  }
}
