import type { MessageKey } from '@db/i18n';
import type { DesktopMessages } from '../locales';
import { tEn, type T } from '../i18n';

type RustKey = MessageKey<DesktopMessages>;

// Rust appends this to another message, which is translated on its own; driver text stays as written.
const IPV6_HINT =
  'This host may only be reachable over IPv6. If your network has no IPv6, use the session pooler string from Connect in your Supabase dashboard.';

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
  'The system keychain did not keep the password.': 'errors.rust.keychainNotSaved',
  'SSH tunnel task failed: {e}': 'errors.rust.sshTaskFailed',
  'SSH connect failed: {e}': 'errors.rust.sshConnectFailed',
  'SSH session failed: {e}': 'errors.rust.sshSessionFailed',
  'SSH handshake failed: {e}': 'errors.rust.sshHandshakeFailed',
  'SSH tunnel bind failed: {e}': 'errors.rust.sshBindFailed',
  'SSH tunnel address failed: {e}': 'errors.rust.sshAddressFailed',
  'SSH password auth failed: {e}': 'errors.rust.sshPasswordAuthFailed',
  'SSH key auth failed: {e}': 'errors.rust.sshKeyAuthFailed',
  'SSH authentication failed': 'errors.rust.sshAuthFailed',
  "The SSH server's key changed again. Connect to check it.": 'errors.rust.sshHostKeyChangedAgain',
  'The SSH server did not identify itself': 'errors.rust.sshNoHostKey',
  'SRV needs a host name without a port, such as cluster0.example.net': 'errors.rust.srvHostNoPort',
  'Unknown read preference {other}': 'errors.rust.unknownReadPreference',
  'The TTL must be zero or more seconds.': 'errors.rust.ttlSeconds',
  'The validation level must be off, moderate or strict.': 'errors.rust.validationLevel',
  'The validation action must be warn or error.': 'errors.rust.validationAction',
  'The loaded document has no _id, so it cannot be replaced.': 'errors.rust.noIdReplace',
  '_id cannot be changed. Insert a copy and delete the original instead.': 'errors.rust.idChanged',
  'The _id index cannot be dropped.': 'errors.rust.idIndexDrop',
  'This document is larger than 16 MB, the most a collection can store.': 'errors.rust.documentTooLarge',
  'The document changed on the server after it was loaded. Reload it and apply your edit again.':
    'errors.rust.documentChanged',
  'This document cannot be saved from its text form: it contains a value that Extended JSON cannot express exactly (for example a sub-document whose only key is "$oid"). Edit it with a query instead.':
    'errors.rust.unrepresentable',
  'No database is selected. Run use <database> first.': 'errors.rust.noDatabaseSelected',
  'A filter needs a field name.': 'errors.rust.filterNeedsField',
  'This database has no project overview': 'errors.rust.noProjectOverview',
  'The import file is no longer open': 'errors.rust.importFileClosed',
  'No user has exactly this email or phone, and looking for it inside longer ones took too long, so the search was stopped. Type the whole email, phone or ID.':
    'errors.rust.userSearchTooSlow',
  'Connected ({version})': 'errors.rust.connected',
  "Use port 5432. The shared pooler's transaction mode (6543) does not support prepared statements.":
    'lib.connection.transactionPooler',
  'The shared pooler needs the project ref in the username, such as postgres.abcdefghijkl.':
    'lib.connection.poolerUser',
  [IPV6_HINT]: 'errors.rust.ipv6Hint',
  'The server did not answer within 15 seconds.': 'errors.rust.connectTimeout',
  'Could not reach the server: {cause}': 'errors.rust.serverUnreachable',
  'The TLS connection failed: {cause}': 'errors.rust.tlsFailed',
  'Could not read a trusted root certificate: {e}': 'errors.rust.rootCertificate',
};

// The labels crates/core/src/engines.rs registers, plus the "Unknown" fallback; server text such as "COPY is not supported" is left alone.
const DIALECTS = 'PostgreSQL|MySQL|SQL Server|SQLite|ClickHouse|DuckDB|MongoDB|Supabase|Unknown';
const OPTION_NAMES = 'srv|directConnection|authSource|authMechanism|replicaSet|readPreference|hosts';

// What each placeholder of a Rust template may capture. `{}` is the dialect label.
const CAPTURES: Record<string, { name: string; source: string }> = {
  '': { name: 'dialect', source: DIALECTS },
  key: { name: 'key', source: OPTION_NAMES },
};
const ANY = '.+';

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface Pattern {
  expression: RegExp;
  key: RustKey;
  params: readonly string[];
}

function patternFor(template: string, key: RustKey): Pattern {
  const params: string[] = [];
  const source = template
    .split(/\{(\w*)\}/)
    .map((part, index) => {
      if (index % 2 === 0) return escapeRegExp(part);
      const capture = CAPTURES[part] ?? { name: part, source: ANY };
      params.push(capture.name);
      return `(${capture.source})`;
    })
    .join('');
  return { expression: new RegExp(`^${source}$`), key, params };
}

// The port range prints fixed bounds in the source, so its numbers are read back out.
const NUMERIC_PATTERNS: readonly Pattern[] = [
  { expression: /^Port must be between (\d+) and (\d+)$/, key: 'errors.rust.portRange', params: ['min', 'max'] },
  {
    expression: /^SSH port must be between (\d+) and (\d+)$/,
    key: 'errors.rust.sshPortRange',
    params: ['min', 'max'],
  },
];

const EXACT = new Map(
  Object.entries(RUST_MESSAGES).filter(
    ([message]) => !message.includes('{') && !NUMERIC_PATTERNS.some(({ expression }) => expression.test(message))
  )
);

const TEMPLATES: readonly Pattern[] = [
  ...NUMERIC_PATTERNS,
  ...Object.entries(RUST_MESSAGES)
    .filter(([message]) => message.includes('{'))
    .map(([message, key]) => patternFor(message, key)),
];

/** The translation of an app-authored Rust message; driver and server text, and anything unknown, comes back as it came in. */
export function localizeInvokeError(message: string, t: T = tEn): string {
  const exact = EXACT.get(message);
  if (exact) return t(exact);
  if (message.endsWith(` ${IPV6_HINT}`)) {
    const before = message.slice(0, -IPV6_HINT.length - 1);
    return `${localizeInvokeError(before, t)} ${t('errors.rust.ipv6Hint')}`;
  }
  for (const { expression, key, params } of TEMPLATES) {
    const match = expression.exec(message);
    if (match) {
      return t(key, Object.fromEntries(params.map((name, index) => [name, match[index + 1]!])));
    }
  }
  return message;
}
