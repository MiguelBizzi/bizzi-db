import { describe, expect, test } from 'bun:test';
import { DIALECTS } from '@db/database';
import { translatorFor } from '../i18n';
import { methodDescription, onlineBuildHint, storageParamHint } from './indexMethodCopy';

const DIALECT_IDS = ['PostgreSQL', 'MySQL', 'SQLServer', 'Supabase'] as const;
const pt = translatorFor('pt-BR').t;

describe('engine copy lookups', () => {
  for (const dialect of DIALECT_IDS) {
    const caps = DIALECTS[dialect].objects.indexes;

    test(`${dialect} descriptions and hints read as the metadata does in English`, () => {
      for (const method of caps.methods) {
        expect(methodDescription(method, dialect)).toBe(method.description);
        for (const spec of method.storageParams) {
          expect(storageParamHint(spec, dialect)).toBe(spec.hint);
        }
      }
      if (caps.onlineBuildHint) expect(onlineBuildHint(caps, dialect)).toBe(caps.onlineBuildHint);
    });

    test(`${dialect} descriptions and hints are translated`, () => {
      for (const method of caps.methods) {
        expect(methodDescription(method, dialect, pt)).not.toBe(method.description);
        for (const spec of method.storageParams) {
          expect(storageParamHint(spec, dialect, pt)).not.toBe(spec.hint);
        }
      }
      if (caps.onlineBuildHint) expect(onlineBuildHint(caps, dialect, pt)).not.toBe(caps.onlineBuildHint);
    });
  }

  test('an unknown method keeps the metadata text', () => {
    expect(methodDescription({ id: 'future', description: 'Later.' }, 'PostgreSQL', pt)).toBe('Later.');
    expect(storageParamHint({ name: 'future', hint: 'Later.' }, 'PostgreSQL', pt)).toBe('Later.');
  });

  test('the default online build hint is translated', () => {
    expect(onlineBuildHint({}, 'PostgreSQL')).toBe('Build without blocking writes. Slower, and runs outside a transaction.');
    expect(onlineBuildHint({}, 'PostgreSQL', pt)).toBe(
      'Constrói sem bloquear gravações. Mais lento e roda fora de uma transação.'
    );
  });
});
