import { describe, expect, test } from 'bun:test';
import { translatorFor } from '../i18n';
import { MessageError } from './messageError';
import { refreshConnectionSchemas } from './refreshSchemas';

describe('refreshConnectionSchemas', () => {
  test('reloads schema for the given connection', async () => {
    const seen: string[] = [];
    const error = await refreshConnectionSchemas(async (id) => {
      seen.push(id);
    }, 'conn_1');
    expect(seen).toEqual(['conn_1']);
    expect(error).toBeNull();
  });

  test('returns a message when introspection fails', async () => {
    const error = await refreshConnectionSchemas(async () => {
      throw new Error('not connected');
    }, 'conn_1');
    expect(error).toBe('not connected');
  });

  test('words the failure in the given language', async () => {
    const error = await refreshConnectionSchemas(
      async () => {
        throw new MessageError('app.errors.schemaEmpty');
      },
      'conn_1',
      translatorFor('es').t
    );
    expect(error).toBe('La actualización del esquema no devolvió ningún esquema');
  });
});
