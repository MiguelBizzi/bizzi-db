import { describe, expect, test } from 'bun:test';
import { secretStoreLongName, secretStoreName } from './platformCopy';
import { translatorFor } from '../i18n';

describe('secretStoreName', () => {
  test('names the store per platform', () => {
    expect(secretStoreName('macos')).toBe('system keychain');
    expect(secretStoreName('linux')).toBe('system keyring');
    expect(secretStoreName('windows')).toBe('Windows Credential Manager');
  });
});

describe('secretStoreLongName', () => {
  test('keeps the existing wording on macOS and Windows', () => {
    expect(secretStoreLongName('macos')).toBe('operating system keychain');
    expect(secretStoreLongName('linux')).toBe(
      'Secret Service keyring (GNOME Keyring or KWallet)',
    );
    expect(secretStoreLongName('windows')).toBe('Windows Credential Manager');
  });
});

describe('localized store names', () => {
  test('reuse the settings catalog wording', () => {
    expect(secretStoreName('macos', translatorFor('pt-BR').t)).toBe('chaves do sistema');
    expect(secretStoreLongName('linux', translatorFor('es').t)).toBe(
      'llavero Secret Service, como GNOME Keyring o KWallet'
    );
  });
});
