import { describe, expect, test } from 'bun:test';
import { applyDialectDefaults, defaultConnectionForm } from './connectionForm';
import {
  applyParsedConnection,
  parseConnectionString,
} from './connectionString';
import { translatorFor } from '../i18n';

describe('parseConnectionString', () => {
  test('treats blank input as empty so the manual form stays in use', () => {
    expect(parseConnectionString('')).toEqual({ ok: true, empty: true });
    expect(parseConnectionString('   ')).toEqual({ ok: true, empty: true });
  });

  test('parses a full postgresql URI with encoded password and sslmode', () => {
    const result = parseConnectionString(
      'postgresql://user:p%40ss@db.example.com:6543/app?sslmode=require',
    );
    expect(result).toEqual({
      ok: true,
      empty: false,
      value: {
        dialect: 'PostgreSQL',
        host: 'db.example.com',
        port: 6543,
        username: 'user',
        password: 'p@ss',
        database: 'app',
        sslMode: 'require',
        params: {},
      },
    });
  });

  test('parses postgres:// with default port and empty password', () => {
    const result = parseConnectionString('postgres://alice@localhost/shop');
    expect(result).toEqual({
      ok: true,
      empty: false,
      value: {
        dialect: 'PostgreSQL',
        host: 'localhost',
        port: 5432,
        username: 'alice',
        password: '',
        database: 'shop',
        sslMode: 'disabled',
        params: {},
      },
    });
  });

  test('parses IPv6 hosts', () => {
    const result = parseConnectionString(
      'postgresql://user:secret@[::1]:5432/app',
    );
    expect(result).toEqual({
      ok: true,
      empty: false,
      value: {
        dialect: 'PostgreSQL',
        host: '::1',
        port: 5432,
        username: 'user',
        password: 'secret',
        database: 'app',
        sslMode: 'disabled',
        params: {},
      },
    });
  });

  test('parses JDBC URIs with user, password, and dbname query params', () => {
    const result = parseConnectionString(
      'jdbc:postgresql://db.example.com:5432/ignored?user=app_user&password=s3cret&dbname=app&sslmode=verify-full',
    );
    expect(result).toEqual({
      ok: true,
      empty: false,
      value: {
        dialect: 'PostgreSQL',
        host: 'db.example.com',
        port: 5432,
        username: 'app_user',
        password: 's3cret',
        database: 'app',
        sslMode: 'enabled',
        params: {},
      },
    });
  });

  test('uses the pathname database when JDBC dbname is absent', () => {
    const result = parseConnectionString(
      'jdbc:postgresql://db.example.com/app?user=app_user&password=s3cret',
    );
    expect(result.ok).toBe(true);
    if (!result.ok || result.empty) throw new Error('expected parse');
    expect(result.value.database).toBe('app');
    expect(result.value.username).toBe('app_user');
    expect(result.value.sslMode).toBe('require');
  });

  test('requires SSL on remote hosts when sslmode is omitted', () => {
    const result = parseConnectionString(
      'postgresql://user:secret@db.example.com/app',
    );
    expect(result.ok).toBe(true);
    if (!result.ok || result.empty) throw new Error('expected parse');
    expect(result.value.sslMode).toBe('require');
  });

  test('honors explicit sslmode=disable on a remote host', () => {
    const result = parseConnectionString(
      'postgresql://user:secret@db.example.com/app?sslmode=disable',
    );
    expect(result.ok).toBe(true);
    if (!result.ok || result.empty) throw new Error('expected parse');
    expect(result.value.sslMode).toBe('disabled');
  });

  test('maps ssl=true and allow/prefer to require, verify-ca to enabled', () => {
    expect(
      parseConnectionString('postgresql://u:p@h/db?ssl=true'),
    ).toMatchObject({
      ok: true,
      empty: false,
      value: { sslMode: 'require' },
    });
    expect(
      parseConnectionString('postgresql://u:p@h/db?sslmode=prefer'),
    ).toMatchObject({
      ok: true,
      empty: false,
      value: { sslMode: 'require' },
    });
    expect(
      parseConnectionString('postgresql://u:p@h/db?sslmode=verify-ca'),
    ).toMatchObject({
      ok: true,
      empty: false,
      value: { sslMode: 'enabled' },
    });
  });

  test('reads a unix socket host from the host query param', () => {
    const result = parseConnectionString(
      'postgresql:///mydb?host=/var/run/postgresql',
    );
    expect(result).toEqual({
      ok: true,
      empty: false,
      value: {
        dialect: 'PostgreSQL',
        host: '/var/run/postgresql',
        port: 5432,
        username: '',
        password: '',
        database: 'mydb',
        sslMode: 'require',
        params: {},
      },
    });
  });

  test('parses a mysql URI and leaves the database optional', () => {
    const result = parseConnectionString('mysql://root:mysql@127.0.0.1:3307/shop');
    expect(result).toEqual({
      ok: true,
      empty: false,
      value: {
        dialect: 'MySQL',
        host: '127.0.0.1',
        port: 3307,
        username: 'root',
        password: 'mysql',
        database: 'shop',
        sslMode: 'disabled',
        params: {},
      },
    });
    expect(parseConnectionString('mysql://root@localhost').ok).toBe(true);
    const mssql = parseConnectionString('sqlserver://sa:secret@127.0.0.1:1434?database=shop');
    expect(mssql.ok && !mssql.empty && mssql.value.dialect).toBe('SQLServer');
    if (mssql.ok && !mssql.empty) {
      expect(mssql.value.port).toBe(1434);
      expect(mssql.value.database).toBe('shop');
      expect(mssql.value.username).toBe('sa');
    }
    const mssqlPath = parseConnectionString('mssql://sa@127.0.0.1/shop');
    expect(mssqlPath.ok && !mssqlPath.empty && mssqlPath.value.port).toBe(1433);
    const jdbc = parseConnectionString('jdbc:mysql://root:mysql@127.0.0.1:3306/shop');
    expect(jdbc.ok && !jdbc.empty && jdbc.value.dialect).toBe('MySQL');
    if (jdbc.ok && !jdbc.empty) expect(jdbc.value.port).toBe(3306);
  });

  test('rejects unsupported engines with an actionable message', () => {
    const cases = [
      ['mariadb://root@localhost/app', 'MariaDB'],
      ['sqlite:///tmp/app.db', 'SQLite'],
      ['clickhouse://localhost/app', 'ClickHouse'],
      ['duckdb:///tmp/app.duckdb', 'DuckDB'],
    ] as const;

    for (const [uri, engine] of cases) {
      expect(parseConnectionString(uri)).toEqual({
        ok: false,
        error: `${engine} is not supported yet. Choose a supported database or fill in the form manually.`,
      });
    }
  });

  test('rejects garbage and missing-host URIs', () => {
    const message =
      'Could not parse connection string. Please check the format.';
    expect(parseConnectionString('not-a-uri')).toEqual({
      ok: false,
      error: message,
    });
    expect(parseConnectionString('redis://localhost:6379/0')).toEqual({
      ok: false,
      error: message,
    });
    expect(parseConnectionString('postgresql:///mydb')).toEqual({
      ok: false,
      error: message,
    });
  });
});

describe('applyParsedConnection', () => {
  test('fills connection fields and replaces the default display name', () => {
    const form = defaultConnectionForm();
    const next = applyParsedConnection(form, {
      host: 'db.example.com',
      port: 6543,
      username: 'app_user',
      password: 's3cret',
      database: 'app',
      sslMode: 'require',
    });
    expect(next.host).toBe('db.example.com');
    expect(next.port).toBe(6543);
    expect(next.username).toBe('app_user');
    expect(next.password).toBe('s3cret');
    expect(next.databaseName).toBe('app');
    expect(next.sslMode).toBe('require');
    expect(next.name).toBe('app @ db.example.com');
    expect(next.poolSize).toBe(form.poolSize);
    expect(next.environment).toBe(form.environment);
  });

  test('preserves folder, SSH, and a custom display name', () => {
    const form = {
      ...defaultConnectionForm(),
      name: 'Prod replica',
      folderId: 'folder_9',
      environment: 'production' as const,
      poolSize: 12,
      sshEnabled: true,
      sshHost: 'bastion.example.com',
      sshPort: 2222,
      sshUser: 'jump',
      sshAuth: 'privateKey' as const,
      sshKeyPath: '/tmp/id_ed25519',
    };
    const next = applyParsedConnection(form, {
      host: 'db.example.com',
      port: 5432,
      username: 'app_user',
      password: 's3cret',
      database: 'app',
      sslMode: 'enabled',
      params: {},
    });
    expect(next.name).toBe('Prod replica');
    expect(next.folderId).toBe('folder_9');
    expect(next.environment).toBe('production');
    expect(next.poolSize).toBe(12);
    expect(next.sshEnabled).toBe(true);
    expect(next.sshHost).toBe('bastion.example.com');
    expect(next.sshPort).toBe(2222);
    expect(next.sshUser).toBe('jump');
    expect(next.sshAuth).toBe('privateKey');
    expect(next.sshKeyPath).toBe('/tmp/id_ed25519');
  });
});

describe('parseConnectionString for MongoDB', () => {
  test('accepts the Atlas "Connect → Drivers" string and reports the options it ignores', () => {
    const result = parseConnectionString(
      'mongodb+srv://ann:p%40ss@cluster0.abcde.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0',
    );
    expect(result).toEqual({
      ok: true,
      empty: false,
      value: {
        dialect: 'MongoDB',
        host: 'cluster0.abcde.mongodb.net',
        port: 27017,
        username: 'ann',
        password: 'p@ss',
        database: '',
        sslMode: 'enabled',
        params: { srv: 'true' },
      },
      ignoredOptions: ['retryWrites', 'w', 'appName'],
    });
  });

  test('ignores retryReads and any w value, case-insensitively, keeping allowed options', () => {
    const result = parseConnectionString('mongodb://h/shop?RETRYREADS=false&w=1&authSource=admin');
    expect(result.ok && !result.empty && result.value.params).toEqual({ authSource: 'admin' });
    expect(result.ok && !result.empty && result.ignoredOptions).toEqual(['RETRYREADS', 'w']);
  });

  test('still rejects options that change behaviour', () => {
    const result = parseConnectionString(
      'mongodb+srv://ann:p%40ss@cluster0.x.net/shop?retryWrites=true&tlsCAFile=/etc/ca.pem',
    );
    expect(result).toEqual({
      ok: false,
      error: 'Unsupported option tlsCAFile. Remove it or set it after connecting.',
    });
  });

  test('names a profile without a database after its host alone', () => {
    const parsed = parseConnectionString('mongodb+srv://ann:x@cluster0.x.net/');
    if (!parsed.ok || parsed.empty) throw new Error('expected a parse');
    expect(applyParsedConnection(defaultConnectionForm(), parsed.value).name).toBe('cluster0.x.net');
    const withDb = parseConnectionString('mongodb://h/shop');
    if (!withDb.ok || withDb.empty) throw new Error('expected a parse');
    expect(applyParsedConnection(defaultConnectionForm(), withDb.value).name).toBe('shop @ h');
  });

  test('parses mongodb+srv with auth source', () => {
    const result = parseConnectionString(
      'mongodb+srv://ann:p%40ss@cluster0.x.net/shop?authSource=admin',
    );
    expect(result).toEqual({
      ok: true,
      empty: false,
      value: {
        dialect: 'MongoDB',
        host: 'cluster0.x.net',
        port: 27017,
        username: 'ann',
        password: 'p@ss',
        database: 'shop',
        sslMode: 'enabled',
        params: { srv: 'true', authSource: 'admin' },
      },
    });
  });

  test('an SRV URI can turn TLS off explicitly', () => {
    const result = parseConnectionString('mongodb+srv://ann:x@c.example.net/?tls=false');
    expect(result.ok && !result.empty && result.value.sslMode).toBe('disabled');
  });

  test('rejects a port on an SRV host', () => {
    const result = parseConnectionString('mongodb+srv://ann:x@c.example.net:27017/shop');
    expect(result.ok).toBe(false);
  });

  test('parses a replica set seed list', () => {
    const result = parseConnectionString('mongodb://a:1,b:2,c:3/?replicaSet=rs0');
    expect(result).toEqual({
      ok: true,
      empty: false,
      value: {
        dialect: 'MongoDB',
        host: 'a',
        port: 1,
        username: '',
        password: '',
        database: '',
        sslMode: 'require',
        params: { replicaSet: 'rs0', hosts: 'b:2,c:3' },
      },
    });
  });

  test('keeps brackets around IPv6 seed hosts', () => {
    const result = parseConnectionString('mongodb://a,[::1]:27018/');
    expect(result.ok && !result.empty && result.value.params.hosts).toBe('[::1]:27018');
  });

  test('maps tls options to the SSL mode and drops default booleans', () => {
    const insecure = parseConnectionString(
      'mongodb://localhost/?tls=true&tlsAllowInvalidCertificates=true&directConnection=false',
    );
    expect(insecure.ok && !insecure.empty && insecure.value.sslMode).toBe('require');
    expect(insecure.ok && !insecure.empty && insecure.value.params).toEqual({});
    const secure = parseConnectionString('mongodb://localhost:27018/?ssl=true&directConnection=true');
    expect(secure.ok && !secure.empty && secure.value.sslMode).toBe('enabled');
    expect(secure.ok && !secure.empty && secure.value.port).toBe(27018);
    expect(secure.ok && !secure.empty && secure.value.params).toEqual({ directConnection: 'true' });
  });

  test('keeps relational URIs free of params', () => {
    const result = parseConnectionString('postgres://alice@localhost/shop');
    expect(result.ok && !result.empty && result.value.params).toEqual({});
  });
});

describe('parseConnectionString localized', () => {
  test('errors follow the locale', () => {
    expect(parseConnectionString('nonsense', translatorFor('pt-BR').t)).toEqual({
      ok: false,
      error: 'Não foi possível interpretar a string de conexão. Verifique o formato.',
    });
    expect(parseConnectionString('sqlite://x', translatorFor('es').t)).toMatchObject({
      error: expect.stringContaining('SQLite todavía no es compatible'),
    });
  });
});

function parsedOk(uri: string) {
  const result = parseConnectionString(uri);
  if (!result.ok || result.empty) throw new Error('expected a parse');
  return result;
}

describe('parseConnectionString for Supabase hosts', () => {
  test('a direct connection is Supabase over TLS with no notices', () => {
    const result = parsedOk('postgresql://postgres:pw@db.abc.supabase.co:5432/postgres');
    expect(result.value).toMatchObject({ dialect: 'Supabase', port: 5432, sslMode: 'require', password: 'pw' });
    expect(result).not.toHaveProperty('notices');
  });

  test("the shared pooler's transaction port becomes the session port", () => {
    const result = parsedOk('postgresql://postgres.abc:pw@aws-0-eu-west-1.pooler.supabase.com:6543/postgres');
    expect(result.value).toMatchObject({ dialect: 'Supabase', port: 5432, username: 'postgres.abc' });
    expect(result.notices).toEqual(['sessionPooler']);
  });

  test('the dedicated pooler keeps port 6543', () => {
    const result = parsedOk('postgresql://postgres:pw@db.abc.supabase.co:6543/postgres');
    expect(result.value).toMatchObject({ dialect: 'Supabase', port: 6543 });
    expect(result).not.toHaveProperty('notices');
  });

  test('a dashboard placeholder leaves the password empty', () => {
    for (const placeholder of [
      '[YOUR-PASSWORD]',
      '[YOUR-DATABASE-PASSWORD]',
      '%5BYOUR-PASSWORD%5D',
      '%5BYOUR-DATABASE-PASSWORD%5D',
    ]) {
      for (const uri of [
        `postgresql://postgres:${placeholder}@db.abc.supabase.co:5432/postgres`,
        `jdbc:postgresql://db.abc.supabase.co:5432/postgres?user=postgres&password=${placeholder}`,
      ]) {
        const result = parsedOk(uri);
        expect(result.value.password).toBe('');
        expect(result.notices).toEqual(['passwordPlaceholder']);
      }
    }
  });

  test('both notices can apply to one string', () => {
    const result = parsedOk(
      'postgresql://postgres.abc:[YOUR-PASSWORD]@aws-0-eu-west-1.pooler.supabase.com:6543/postgres',
    );
    expect(result.notices).toEqual(['sessionPooler', 'passwordPlaceholder']);
  });

  test('notices never carry the password', () => {
    const result = parsedOk('postgresql://postgres.abc:hunter2@aws-0-eu-west-1.pooler.supabase.com:6543/postgres');
    expect(JSON.stringify(result.notices)).not.toContain('hunter2');
  });

  test('matches hosts regardless of case', () => {
    expect(parsedOk('postgresql://u:p@DB.ABC.Supabase.CO/db').value.dialect).toBe('Supabase');
    expect(parsedOk('postgresql://u:p@supabase.com/db').value.dialect).toBe('Supabase');
  });

  test('leaves look-alike hosts and other schemes alone', () => {
    expect(parsedOk('postgresql://u:p@notsupabase.co/db').value.dialect).toBe('PostgreSQL');
    expect(parsedOk('postgresql://u:p@supabase.co.evil.com/db').value.dialect).toBe('PostgreSQL');
    expect(parsedOk('mysql://u:p@db.abc.supabase.co/x').value.dialect).toBe('MySQL');
  });

  test('keeps a placeholder-looking password on other hosts', () => {
    const result = parsedOk('postgresql://u:[YOUR-PASSWORD]@db.example.com/app');
    expect(result.value.password).toBe('[YOUR-PASSWORD]');
    expect(result).not.toHaveProperty('notices');
  });
});

describe('applyParsedConnection with Supabase', () => {
  const local = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';

  test('a local stack pasted with Supabase selected stays Supabase, without TLS', () => {
    const form = applyDialectDefaults(defaultConnectionForm(), 'Supabase');
    const next = applyParsedConnection(form, parsedOk(local).value);
    expect(next).toMatchObject({ dialect: 'Supabase', sslMode: 'disabled', port: 54322, poolSize: 4 });
  });

  test('the same string with MySQL selected becomes PostgreSQL', () => {
    const form = applyDialectDefaults(defaultConnectionForm(), 'MySQL');
    expect(applyParsedConnection(form, parsedOk(local).value).dialect).toBe('PostgreSQL');
  });

  test('a pasted Supabase string takes the Supabase pool size unless the user set one', () => {
    const value = parsedOk('postgresql://postgres:pw@db.abc.supabase.co/postgres').value;
    expect(applyParsedConnection(defaultConnectionForm(), value).poolSize).toBe(4);
    expect(applyParsedConnection({ ...defaultConnectionForm(), poolSize: 12 }, value).poolSize).toBe(12);
    expect(applyParsedConnection(defaultConnectionForm(), value).name).toBe('postgres @ db.abc.supabase.co');
  });
});

describe('parseConnectionString for Supabase edge cases', () => {
  const password = 'p@:/#%?';

  test('decodes a password with URL characters', () => {
    const encoded = encodeURIComponent(password);
    for (const uri of [
      `postgresql://postgres:${encoded}@db.abc.supabase.co:5432/postgres`,
      `jdbc:postgresql://db.abc.supabase.co:5432/postgres?user=postgres&password=${encoded}`,
    ]) {
      expect(parsedOk(uri).value.password).toBe(password);
    }
  });

  test('keeps a custom role before the project ref', () => {
    const result = parsedOk('postgresql://limited.abc:pw@aws-0-eu-west-1.pooler.supabase.com:5432/postgres');
    expect(result.value).toMatchObject({ dialect: 'Supabase', username: 'limited.abc', port: 5432 });
    expect(result).not.toHaveProperty('notices');
  });

  test('applies the host rules to a pasted host in capitals, with spaces around the string', () => {
    const result = parsedOk('  postgresql://postgres.abc:pw@AWS-0-EU-WEST-1.POOLER.SUPABASE.COM:6543/postgres \n');
    expect(result.value).toMatchObject({ dialect: 'Supabase', port: 5432, sslMode: 'require' });
    expect(result.notices).toEqual(['sessionPooler']);
  });
});
