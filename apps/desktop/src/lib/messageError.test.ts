import { describe, expect, test } from 'bun:test';
import { translatorFor } from '../i18n';
import { MessageError } from './messageError';

describe('MessageError', () => {
  test('its message is the English text, so tests and logs read as before', () => {
    const error = new MessageError('document.edit.bool');
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('Boolean must be true or false.');
  });

  test('text renders the same key in the reader locale', () => {
    const error = new MessageError('document.edit.range', { label: 'Int32', min: '1', max: '9' });
    expect(error.message).toBe('Int32 must be between 1 and 9.');
    expect(error.text(translatorFor('pt-BR').t)).toBe('Int32 deve estar entre 1 e 9.');
    expect(error.text(translatorFor('es').t)).toBe('Int32 debe estar entre 1 y 9.');
  });

  test('a prefix leads the message in every locale', () => {
    const error = new MessageError('document.edit.enterJson', {}, 'address');
    expect(error.message).toBe('address: Enter a JSON value.');
    expect(error.text(translatorFor('pt-BR').t)).toBe('address: Informe um valor JSON.');
  });
});
