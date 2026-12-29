import { describe, expect, test } from 'bun:test';
import { secretStoreName } from './platformCopy';
import { translatorFor } from '../i18n';

describe('secretStoreName', () => {
  test('names the store per platform', () => {
    expect(secretStoreName('macos')).toBe('system keychain');
    expect(secretStoreName('linux')).toBe('system keyring');
    expect(secretStoreName('windows')).toBe('Windows Credential Manager');
  });
});

describe('localized store names', () => {
  test('reuse the settings catalog wording', () => {
    expect(secretStoreName('macos', translatorFor('pt-BR').t)).toBe('chaves do sistema');
  });
});
