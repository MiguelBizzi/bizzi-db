import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { translatorFor } from '../i18n';
import { localizeInvokeError, RUST_MESSAGES } from './rustMessages';

const REPO_ROOT = join(import.meta.dir, '../../../..');

const SOURCES = [
  'crates/core/src/adapter.rs',
  'crates/core/src/profiles.rs',
  'crates/core/src/engines.rs',
  'crates/storage/src/secrets.rs',
  'crates/supabase/src/endpoint.rs',
  'crates/supabase/src/overview/find.rs',
  'crates/postgres/src/connect_error.rs',
  'crates/postgres/src/tls.rs',
  'apps/desktop/src-tauri/src/lib.rs',
  'apps/desktop/src-tauri/src/import.rs',
  'apps/desktop/src-tauri/src/ssh_tunnel.rs',
  'apps/desktop/src-tauri/src/crash_log.rs',
  ...[...new Bun.Glob('*.rs').scanSync(join(REPO_ROOT, 'crates/mongo/src'))].map((file) => `crates/mongo/src/${file}`),
];

// Internal protocol errors between the webview and Rust that the UI never shows as written.
const NOT_USER_FACING = new Set([
  // The label an unregistered dialect falls back to; it only fills the {} of another message.
  'Unknown',
  // A developer error of the Rust API, never reachable from the UI.
  'SRV connections are resolved through DNS; use resolve_options',
  // The trait's default, which every engine overrides.
  'Viewing routine source is not supported for this database',
  'Export payload must be raw bytes',
  'Missing {name} header',
  'Invalid header encoding',
]);

const MESSAGE_CONTEXT = /\b(?:Err|ok_or_else|ok_or|map_err|msg)\s*\(/g;
const CONST_STR = /const\s+[A-Z_]+\s*:\s*&str\s*=\s*("(?:[^"\\]|\\.)*")/g;
const STATIC_STR_FN = /->\s*&'static str\s*\{/g;
const STRING_LITERAL = /"((?:[^"\\]|\\.)*)"/g;

function withoutTests(source: string): string {
  const index = source.indexOf('#[cfg(test)]');
  return index === -1 ? source : source.slice(0, index);
}

function balancedSpan(source: string, open: number): string {
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '"') {
      i += 1;
      while (i < source.length && source[i] !== '"') i += source[i] === '\\' ? 2 : 1;
    } else if (source[i] === '(' || source[i] === '{') depth += 1;
    else if (source[i] === ')' || source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open, i + 1);
    }
  }
  return source.slice(open);
}

function literalsIn(text: string): string[] {
  return [...text.matchAll(STRING_LITERAL)].map((match) => match[1]!.replace(/\\"/g, '"'));
}

function messageLiterals(source: string): string[] {
  const code = withoutTests(source);
  const found: string[] = [];
  for (const match of code.matchAll(MESSAGE_CONTEXT)) {
    found.push(...literalsIn(balancedSpan(code, match.index! + match[0].length - 1)));
  }
  for (const match of code.matchAll(CONST_STR)) found.push(...literalsIn(match[1]!));
  for (const match of code.matchAll(STATIC_STR_FN)) {
    found.push(...literalsIn(balancedSpan(code, match.index! + match[0].length - 1)));
  }
  return found;
}

describe('app-authored Rust messages', () => {
  for (const path of SOURCES) {
    test(`${path} messages all have a catalog key`, async () => {
      const source = await Bun.file(join(REPO_ROOT, path)).text();
      const literals = messageLiterals(source);
      if (!path.startsWith('crates/mongo/')) expect(literals.length).toBeGreaterThan(0);
      const unmapped = literals.filter(
        (literal) => /^[A-Z]/.test(literal) && !(literal in RUST_MESSAGES) && !NOT_USER_FACING.has(literal)
      );
      expect(unmapped).toEqual([]);
    });
  }

  test('every mapped message is one the Rust source still writes', async () => {
    const sources = await Promise.all(SOURCES.map((path) => Bun.file(join(REPO_ROOT, path)).text()));
    const code = sources.map(withoutTests).join('\n');
    const stale = Object.keys(RUST_MESSAGES).filter((message) => !code.includes(`"${message.replace(/"/g, '\\"')}"`));
    expect(stale).toEqual([]);
  });

  test('every mapped message exists in the English catalog', () => {
    const t = translatorFor('en');
    for (const key of Object.values(RUST_MESSAGES)) expect(t.has(key)).toBe(true);
  });
});

describe('localizeInvokeError', () => {
  test('translates an exact match', () => {
    expect(localizeInvokeError('Host is required', translatorFor('pt-BR').t)).toBe('Informe o host');
    expect(localizeInvokeError('Host is required', translatorFor('es').t)).toBe('Ingresa el host');
  });

  test('keeps English output byte-identical', () => {
    const { t } = translatorFor('en');
    for (const message of Object.keys(RUST_MESSAGES)) {
      if (!message.includes('{') && !/\d/.test(message)) expect(localizeInvokeError(message, t)).toBe(message);
    }
  });

  test('carries the numbers of a port range as params', () => {
    expect(localizeInvokeError('Port must be between 1 and 65535', translatorFor('pt-BR').t)).toBe(
      'A porta deve estar entre 1 e 65535'
    );
    expect(localizeInvokeError('SSH port must be between 1 and 65535', translatorFor('es').t)).toBe(
      'El puerto SSH debe estar entre 1 y 65535'
    );
    expect(localizeInvokeError('Port must be between 1 and 65535', translatorFor('en').t)).toBe(
      'Port must be between 1 and 65535'
    );
  });

  test('carries named parts of a message as params', () => {
    expect(localizeInvokeError('PostgreSQL is not supported', translatorFor('pt-BR').t)).toBe(
      'PostgreSQL não é suportado'
    );
    expect(localizeInvokeError('Connection option authSource is not valid', translatorFor('es').t)).toBe(
      'La opción de conexión authSource no es válida'
    );
  });

  test('recognises every engine label Rust registers', () => {
    expect(localizeInvokeError('Supabase is not supported', translatorFor('pt-BR').t)).toBe(
      'Supabase não é suportado'
    );
  });

  test('leaves driver text that only resembles a template untouched', () => {
    const { t } = translatorFor('es');
    for (const message of ['COPY is not supported', 'TLS is not supported', 'feature is not supported']) {
      expect(localizeInvokeError(message, t)).toBe(message);
    }
  });

  test('English round-trips every template family byte for byte', () => {
    const { t } = translatorFor('en');
    for (const message of [
      'Port must be between 1 and 65535',
      'SSH port must be between 1 and 65535',
      'PostgreSQL is not supported',
      'SQL Server is a document database; SQL is not available on this connection',
      'MongoDB is a SQL database; document commands are not available',
      'Unknown connection option foo',
      'Connection option authSource is not valid',
      'SSH connect failed: connection refused (os error 111)',
      'Unknown read preference nearest2',
      'Connected (PostgreSQL 16.2)',
    ]) {
      expect(localizeInvokeError(message, t)).toBe(message);
    }
  });

  test('carries free-form parts through unchanged', () => {
    expect(localizeInvokeError('Connected (PostgreSQL 16.2)', translatorFor('pt-BR').t)).toBe(
      'Conectado (PostgreSQL 16.2)'
    );
    expect(localizeInvokeError('SSH connect failed: refused', translatorFor('es').t)).toBe(
      'Falló la conexión SSH: refused'
    );
  });

  test('translates the refusals of the shared pooler', () => {
    const port = "Use port 5432. The shared pooler's transaction mode (6543) does not support prepared statements.";
    const user = 'The shared pooler needs the project ref in the username, such as postgres.abcdefghijkl.';
    for (const message of [port, user]) expect(localizeInvokeError(message, translatorFor('en').t)).toBe(message);
    expect(localizeInvokeError(port, translatorFor('pt-BR').t)).toBe(
      'Use a porta 5432. O modo de transação do pooler compartilhado (6543) não suporta prepared statements.'
    );
    expect(localizeInvokeError(user, translatorFor('es').t)).toBe(
      'El pooler compartido necesita la referencia del proyecto en el nombre de usuario, como postgres.abcdefghijkl.'
    );
  });

  test('translates a message whose digits are only an example', () => {
    const { t } = translatorFor('pt-BR');
    expect(localizeInvokeError('SRV needs a host name without a port, such as cluster0.example.net', t)).toBe(
      t('errors.rust.srvHostNoPort')
    );
  });

  test('translates the IPv6 hint and leaves the driver message before it', () => {
    const driver = 'COPY failed.';
    const message = `${driver} This host may only be reachable over IPv6. If your network has no IPv6, use the session pooler string from Connect in your Supabase dashboard.`;
    expect(localizeInvokeError(message, translatorFor('en').t)).toBe(message);
    expect(localizeInvokeError(message, translatorFor('pt-BR').t)).toBe(
      `${driver} Este host pode ser acessível somente por IPv6. Se a sua rede não tiver IPv6, use a string do pooler de sessão em Connect, no painel do Supabase.`
    );
    expect(localizeInvokeError(message, translatorFor('es').t)).toBe(
      `${driver} Es posible que este host solo sea accesible por IPv6. Si tu red no tiene IPv6, usa la cadena del pooler de sesión desde Connect en el panel de Supabase.`
    );
  });

  test('translates the connect timeout, alone and before the IPv6 hint', () => {
    const timeout = 'The server did not answer within 15 seconds.';
    const hinted = `${timeout} This host may only be reachable over IPv6. If your network has no IPv6, use the session pooler string from Connect in your Supabase dashboard.`;
    for (const message of [timeout, hinted]) expect(localizeInvokeError(message, translatorFor('en').t)).toBe(message);
    for (const [locale, translated] of [
      ['pt-BR', 'O servidor não respondeu em 15 segundos.'],
      ['es', 'El servidor no respondió en 15 segundos.'],
    ] as const) {
      const { t } = translatorFor(locale);
      expect(localizeInvokeError(timeout, t)).toBe(translated);
      expect(localizeInvokeError(hinted, t)).toBe(`${translated} ${t('errors.rust.ipv6Hint')}`);
    }
  });

  test('translates why a connection failed and keeps the driver cause', () => {
    const unreached = 'Could not reach the server: Connection refused (os error 61)';
    const tls = 'The TLS connection failed: server does not support TLS';
    for (const message of [unreached, tls]) expect(localizeInvokeError(message, translatorFor('en').t)).toBe(message);
    expect(localizeInvokeError(unreached, translatorFor('pt-BR').t)).toBe(
      'Não foi possível acessar o servidor: Connection refused (os error 61)'
    );
    expect(localizeInvokeError(tls, translatorFor('es').t)).toBe('Falló la conexión TLS: server does not support TLS');
    const { t } = translatorFor('es');
    const hint =
      'This host may only be reachable over IPv6. If your network has no IPv6, use the session pooler string from Connect in your Supabase dashboard.';
    expect(localizeInvokeError(`${unreached}. ${hint}`, t)).toBe(
      `No se pudo acceder al servidor: Connection refused (os error 61). ${t('errors.rust.ipv6Hint')}`
    );
  });

  test('passes anything else through untouched', () => {
    const { t } = translatorFor('es');
    expect(localizeInvokeError('relation "x" does not exist', t)).toBe('relation "x" does not exist');
    expect(localizeInvokeError('the host is not supported', t)).toBe('the host is not supported');
  });
});
