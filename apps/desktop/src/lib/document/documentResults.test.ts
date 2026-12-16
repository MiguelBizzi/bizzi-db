import { describe, expect, test } from 'bun:test';
import type { DocValue, DocumentCommandResult } from '@db/shared';
import { translatorFor } from '../../i18n';
import { defaultQueryDatabase, resultDocuments, resultExportFile, resultSummary } from './documentResults';

const doc = (n: number): DocValue => ({ t: 'object', entries: [['n', { t: 'int32', v: String(n) }]] });

const base: DocumentCommandResult = {
  id: 'r1',
  command: 'db.users.find()',
  timestamp: '2026-01-01T00:00:00Z',
  executionTimeMs: 12,
};

describe('resultDocuments', () => {
  test('a cursor result lists its documents, a value result its single value', () => {
    expect(resultDocuments({ ...base, documents: [doc(1), doc(2)] })).toHaveLength(2);
    expect(resultDocuments({ ...base, value: doc(3) })).toHaveLength(1);
    expect(resultDocuments(base)).toEqual([]);
  });
});

describe('resultSummary', () => {
  test('lists time, document count and affected', () => {
    expect(resultSummary({ ...base, documents: [doc(1)] })).toEqual(['12 ms', '1 document']);
    expect(resultSummary({ ...base, documents: [doc(1), doc(2)], affected: 2 })).toEqual([
      '12 ms',
      '2 documents',
      '2 affected',
    ]);
    expect(resultSummary({ ...base, value: doc(1) })).toEqual(['12 ms']);
    expect(resultSummary({ ...base, affected: 0 })).toEqual(['12 ms', '0 affected']);
  });
});

describe('resultExportFile', () => {
  test('is a JSON array of the editable form of each document', () => {
    const file = resultExportFile({ ...base, documents: [doc(1), doc(2)] }, 'users');
    expect(file.extension).toBe('json');
    expect(file.fileName).toBe('users.json');
    expect(JSON.parse(file.content)).toEqual([{ n: 1 }, { n: 2 }]);
  });

  test('falls back to a generic file name', () => {
    expect(resultExportFile({ ...base, value: doc(1) }, '').fileName).toBe('result.json');
  });
});

describe('defaultQueryDatabase', () => {
  const colls = [{ database: 'shop' }, { database: 'analytics' }];
  test('prefers the profile database, then the first collection database, then test', () => {
    expect(defaultQueryDatabase('main', colls)).toBe('main');
    expect(defaultQueryDatabase('', colls)).toBe('shop');
    expect(defaultQueryDatabase('', [])).toBe('test');
  });
});

describe('resultSummary localized', () => {
  test('counts use plural forms of the reader locale and keep the raw number', () => {
    const pt = translatorFor('pt-BR').t;
    const many = Array.from({ length: 1234 }, (_, i) => doc(i));
    expect(resultSummary({ ...base, documents: [doc(1)], affected: 1 }, pt)).toEqual(['12 ms', '1 documento', '1 afetado']);
    expect(resultSummary({ ...base, documents: many }, translatorFor('en').t)).toEqual(['12 ms', '1234 documents']);
  });

  test('affected counts agree in number in pt-BR and es, and read the same in English', () => {
    const affected = (n: number, locale: 'en' | 'pt-BR' | 'es') =>
      resultSummary({ ...base, affected: n }, translatorFor(locale).t)[1];
    expect(affected(0, 'pt-BR')).toBe('Nenhum afetado');
    expect(affected(5, 'pt-BR')).toBe('5 afetados');
    expect(affected(1, 'es')).toBe('1 afectado');
    expect(affected(2, 'es')).toBe('2 afectados');
    expect(affected(1, 'en')).toBe('1 affected');
    expect(affected(3, 'en')).toBe('3 affected');
  });
});

describe('document counts of zero', () => {
  test('pt-BR says Nenhum documento, es keeps 0 documentos', () => {
    expect(resultSummary({ ...base, documents: [] }, translatorFor('pt-BR').t)[1]).toBe('Nenhum documento');
    expect(resultSummary({ ...base, documents: [] }, translatorFor('es').t)[1]).toBe('0 documentos');
  });
});
