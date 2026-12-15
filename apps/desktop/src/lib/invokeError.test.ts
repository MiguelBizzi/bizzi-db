import { describe, expect, test } from 'bun:test';
import { translatorFor } from '../i18n';
import { invokeErrorMessage } from './invokeError';
import { MessageError } from './messageError';

describe('invokeErrorMessage', () => {
  test('returns a Tauri string rejection as-is', () => {
    expect(invokeErrorMessage('Connection not found')).toBe('Connection not found');
  });

  test('reads Error.message', () => {
    expect(invokeErrorMessage(new Error('pool exhausted'))).toBe('pool exhausted');
  });

  test('reads a message property on plain objects', () => {
    expect(invokeErrorMessage({ message: 'Not connected' })).toBe('Not connected');
  });

  test('falls back when the payload has no message', () => {
    expect(invokeErrorMessage(undefined)).toBe('Execution error');
    expect(invokeErrorMessage({ code: 1 })).toBe('Execution error');
    expect(invokeErrorMessage('')).toBe('Execution error');
    expect(invokeErrorMessage('', 'Failed to connect')).toBe('Failed to connect');
  });

  test('translates app-authored Rust messages and leaves server text alone', () => {
    const { t } = translatorFor('pt-BR');
    expect(invokeErrorMessage('Connection not found', undefined, t)).toBe('Conexão não encontrada');
    expect(invokeErrorMessage(new Error('relation "x" does not exist'), undefined, t)).toBe(
      'relation "x" does not exist'
    );
    expect(invokeErrorMessage(undefined, undefined, t)).toBe('Erro de execução');
  });

  test('renders a MessageError in the reader language', () => {
    const { t } = translatorFor('pt-BR');
    const error = new MessageError('app.errors.schemaEmpty');
    expect(invokeErrorMessage(error)).toBe('Schema refresh returned no schema');
    expect(invokeErrorMessage(error, 'fallback', t)).toBe('A atualização do schema não retornou nenhum schema');
  });
});
