import { expect, test } from 'bun:test';
import { tEn } from '../../i18n';
import { fileErrorMessage, issueMessage } from './importText';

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
