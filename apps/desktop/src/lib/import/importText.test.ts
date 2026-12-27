import { expect, test } from 'bun:test';
import { tEn } from '../../i18n';
import { fileErrorMessage, issueMessage, issuePlaces } from './importText';

test('a file error names its line when there is one', () => {
  expect(fileErrorMessage({ code: 'unclosedQuote', line: 1200 }, tEn)).toBe(
    'A quote opened on line 1200 is never closed.',
  );
  expect(fileErrorMessage({ code: 'syntax', line: 3 }, tEn)).toBe('The JSON on line 3 is not valid.');
  expect(fileErrorMessage({ code: 'syntax' }, tEn)).toBe('This file is not valid JSON.');
  expect(fileErrorMessage({ code: 'tooLarge' }, tEn)).toBe(
    'This file is larger than 50 MB. Split it and import the parts.',
  );
  expect(fileErrorMessage({ message: 'gone' }, tEn)).toBe('gone');
});

test('a blank required cell points at the way out', () => {
  expect(issueMessage('required', tEn)).toContain('"Don\'t import"');
  expect(issueMessage({ message: 'refused' }, tEn)).toBe('refused');
});

test('CSV errors show the line, JSON ones the record and a line only where it adds something', () => {
  const at = (row: number, line: number) => ({ row, line, issue: 'number' as const });
  expect(issuePlaces('csv', [at(0, 2)])).toEqual({ record: false, line: true });
  expect(issuePlaces('json', [at(0, 1), at(4, 1)])).toEqual({ record: true, line: false });
  expect(issuePlaces('json', [at(0, 1), at(4, 5)])).toEqual({ record: true, line: false });
  expect(issuePlaces('json', [at(0, 1), at(1, 7)])).toEqual({ record: true, line: true });
});
