import type { MessageKey } from '@db/i18n';
import type { DesktopMessages } from '../locales';
import { tEn, type T } from '../i18n';

type RustKey = MessageKey<DesktopMessages>;

// Each key is the message exactly as the Rust source writes it, `{}` or `{name}` placeholders included.
export const RUST_MESSAGES: Record<string, RustKey> = {
  'Folder name is required': 'errors.rust.folderNameRequired',
  'Host is required': 'errors.rust.hostRequired',
  'SQL Server named instances are not supported. Use a host and a port.': 'errors.rust.sqlServerNamedInstance',
  'Port must be between 1 and 65535': 'errors.rust.portRange',
  '{} is not supported': 'errors.rust.dialectNotSupported',
  'Database is required': 'errors.rust.databaseRequired',
  'Username is required': 'errors.rust.usernameRequired',
  'SSH host is required': 'errors.rust.sshHostRequired',
  'SSH port must be between 1 and 65535': 'errors.rust.sshPortRange',
  'SSH username is required': 'errors.rust.sshUsernameRequired',
  'SSH password authentication requires the Windows Credential Manager':
    'errors.rust.sshPasswordNeedsCredentialManager',
  'SSH password authentication requires the system keychain': 'errors.rust.sshPasswordNeedsKeychain',
  'SSH password is required': 'errors.rust.sshPasswordRequired',
  'SSH private key is required': 'errors.rust.sshPrivateKeyRequired',
  'No password stored for this connection': 'errors.rust.noStoredPassword',
  'Password is required': 'errors.rust.passwordRequired',
  'Connection not found': 'errors.rust.connectionNotFound',
  'Not connected': 'errors.rust.notConnected',
  'This connection is a document database; SQL commands are not available': 'errors.rust.notSqlConnection',
  'This connection is a SQL database; document commands are not available':
    'errors.rust.notDocumentConnection',
  '{} is a document database; SQL is not available on this connection': 'errors.rust.dialectNotSql',
  '{} is a SQL database; document commands are not available': 'errors.rust.dialectNotDocument',
  'Unknown connection option {key}': 'errors.rust.unknownOption',
  'Connection option {key} is not valid': 'errors.rust.invalidOption',
  'SSH tunnels reach a single host. Turn off SRV and remove extra hosts, or turn off SSH.':
    'errors.rust.sshSingleHost',
  'The system keyring is not available. Unlock or start your keyring (GNOME Keyring or KWallet) and try again.':
    'errors.rust.keyringUnavailableLinux',
  'The system keychain is not available.': 'errors.rust.keychainUnavailable',
};

// A dialect label is a product name: capitalised words, so server text such as "feature x is not supported" is left alone.
const DIALECT = '[A-Z][A-Za-z0-9]*(?: [A-Z][A-Za-z0-9]*)*';

interface Pattern {
  expression: RegExp;
  key: RustKey;
  params: readonly string[];
}

// Rust messages that carry a value. The port range prints fixed bounds in the source, so its numbers are read back out.
const PATTERNS: readonly Pattern[] = [
  { expression: /^Port must be between (\d+) and (\d+)$/, key: 'errors.rust.portRange', params: ['min', 'max'] },
  {
    expression: /^SSH port must be between (\d+) and (\d+)$/,
    key: 'errors.rust.sshPortRange',
    params: ['min', 'max'],
  },
  {
    expression: new RegExp(`^(${DIALECT}) is not supported$`),
    key: 'errors.rust.dialectNotSupported',
    params: ['dialect'],
  },
  {
    expression: new RegExp(`^(${DIALECT}) is a document database; SQL is not available on this connection$`),
    key: 'errors.rust.dialectNotSql',
    params: ['dialect'],
  },
  {
    expression: new RegExp(`^(${DIALECT}) is a SQL database; document commands are not available$`),
    key: 'errors.rust.dialectNotDocument',
    params: ['dialect'],
  },
  { expression: /^Unknown connection option (\S+)$/, key: 'errors.rust.unknownOption', params: ['key'] },
  { expression: /^Connection option (\S+) is not valid$/, key: 'errors.rust.invalidOption', params: ['key'] },
];

const EXACT = new Map(
  Object.entries(RUST_MESSAGES).filter(([message]) => !message.includes('{') && !/\d/.test(message))
);

/** The translation of an app-authored Rust message; driver and server text, and anything unknown, comes back as it came in. */
export function localizeInvokeError(message: string, t: T = tEn): string {
  const exact = EXACT.get(message);
  if (exact) return t(exact);
  for (const { expression, key, params } of PATTERNS) {
    const match = expression.exec(message);
    if (match) {
      return t(key, Object.fromEntries(params.map((name, index) => [name, match[index + 1]!])));
    }
  }
  return message;
}
