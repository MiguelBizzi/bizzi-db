import type { T } from '../../i18n';
import type { FileError } from './importSession';
import type { RowIssue } from './scanImport';

export function issueMessage(issue: RowIssue['issue'], t: T): string {
  return typeof issue === 'string' ? t(`import.issues.${issue}`) : issue.message;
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
