import { engineMeta, SUPPORTED_ENGINES, type EngineModule } from '@db/database';
import { tEn, type T } from '../i18n';
import type { DatabaseDialect, SslMode } from '../types';
import {
  applyDialectDefaults,
  defaultConnectionForm,
  type ConnectionFormValues,
} from './connectionForm';
import { defaultSslForHost } from './connectionSecurity';

export type ParsedConnection = {
  dialect: DatabaseDialect;
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
  sslMode: SslMode;
  params: Record<string, string>;
};

export type ConnectionNotice = 'sessionPooler' | 'passwordPlaceholder';

export type ParseConnectionStringResult =
  | { ok: true; empty: true }
  /** `ignoredOptions` lists URI options dropped as given, and is absent when none were. */
  | {
      ok: true;
      empty: false;
      value: ParsedConnection;
      ignoredOptions?: string[];
      /** Changes made to what was pasted, absent when none were. */
      notices?: ConnectionNotice[];
    }
  | { ok: false; error: string };

const PASSWORD_PLACEHOLDERS = new Set(['[YOUR-PASSWORD]', '[YOUR-DATABASE-PASSWORD]']);

const UNSUPPORTED_SCHEMES: Record<string, string> = {
  mariadb: 'MariaDB',
  sqlite: 'SQLite',
  clickhouse: 'ClickHouse',
  duckdb: 'DuckDB',
};

export function parseConnectionString(raw: string, t: T = tEn): ParseConnectionStringResult {
  const genericError = t('lib.connection.string.parseFailed');
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, empty: true };

  const scheme = schemeOf(trimmed);
  if (!scheme) {
    return { ok: false, error: genericError };
  }

  const unsupported = UNSUPPORTED_SCHEMES[scheme];
  if (unsupported) {
    return {
      ok: false,
      error: t('lib.connection.string.unsupportedEngine', { name: unsupported }),
    };
  }

  const meta = dialectForScheme(scheme);
  if (!meta) {
    return { ok: false, error: genericError };
  }

  if (meta.paradigm === 'document') {
    return parseDocumentUri(trimmed, meta, t);
  }

  const normalized = trimmed.toLowerCase().startsWith('jdbc:')
    ? trimmed.slice('jdbc:'.length)
    : trimmed;

  let url: URL;
  try {
    url = new URL(normalized);
  } catch {
    return { ok: false, error: genericError };
  }

  const params = url.searchParams;
  const host = unwrapIpv6Host(url.hostname || params.get('host')?.trim() || '');
  if (!host) {
    return { ok: false, error: genericError };
  }

  const engine = engineForHost(meta, host);
  let port = url.port ? Number(url.port) : engine.defaultPort;
  if (!Number.isFinite(port) || port < 1 || port > 65535) {
    return { ok: false, error: genericError };
  }

  const pathDatabase = url.pathname.replace(/^\/+/, '').split('/')[0] ?? '';
  const database = params.get('dbname')?.trim() || params.get('database')?.trim() || pathDatabase;
  const username = params.get('user') ?? decodeComponent(url.username);
  let password = params.get('password') ?? decodeComponent(url.password);

  const notices: ConnectionNotice[] = [];
  if (engine.endpointIssue?.({ host, port, user: username }) === 'transactionPooler') {
    port = engine.defaultPort;
    notices.push('sessionPooler');
  }
  if (engine.hostSuffixes && PASSWORD_PLACEHOLDERS.has(password)) {
    password = '';
    notices.push('passwordPlaceholder');
  }

  return {
    ok: true,
    empty: false,
    value: {
      dialect: engine.id,
      host,
      port,
      username,
      password,
      database,
      sslMode: sslModeFromParams(params, host),
      params: {},
    },
    ...(notices.length > 0 ? { notices } : {}),
  };
}

export function applyParsedConnection(
  form: ConnectionFormValues,
  parsed: ParsedConnection,
): ConnectionFormValues {
  const defaultName = defaultConnectionForm().name;
  const replaceName = !form.name.trim() || form.name === defaultName;
  const dialect = dialectToApply(form.dialect, parsed.dialect);
  return {
    ...applyDialectDefaults(form, dialect),
    host: parsed.host,
    port: parsed.port,
    username: parsed.username,
    password: parsed.password,
    databaseName: parsed.database,
    sslMode: parsed.sslMode,
    params: parsed.params,
    name: replaceName ? (parsed.database ? `${parsed.database} @ ${parsed.host}` : parsed.host) : form.name,
  };
}

/** A self-hosted or local server of a host-matched engine has no domain to recognize it by. */
function dialectToApply(selected: DatabaseDialect, parsed: DatabaseDialect): DatabaseDialect {
  const current = engineMeta(selected);
  const sharesScheme = engineMeta(parsed)?.uriSchemes.some((s) => current?.uriSchemes.includes(s));
  return current?.hostSuffixes && sharesScheme ? selected : parsed;
}

function engineForHost(byScheme: EngineModule, host: string): EngineModule {
  const name = host.toLowerCase();
  const byHost = SUPPORTED_ENGINES.find(
    (engine) =>
      engine.uriSchemes.some((scheme) => byScheme.uriSchemes.includes(scheme)) &&
      engine.hostSuffixes?.some((suffix) => name === suffix || name.endsWith(`.${suffix}`)),
  );
  return byHost ?? byScheme;
}

function dialectForScheme(scheme: string) {
  const bare = scheme.startsWith('jdbc:') ? scheme.slice('jdbc:'.length) : scheme;
  return SUPPORTED_ENGINES.find((engine) => engine.uriSchemes.includes(bare));
}

const BOOLEAN_PARAMS_FALSE = new Set(['false', '0']);

/** Query keys read as SSL settings instead of connection params. */
const TLS_KEYS = new Set(['tls', 'ssl', 'tlsallowinvalidcertificates']);

/**
 * Atlas puts these in every "Connect → Drivers" string. Retries and write concern stay at the
 * driver defaults, and the app names itself, so dropping them changes nothing the user relies on.
 */
const IGNORED_KEYS = new Set(['retrywrites', 'retryreads', 'w', 'appname']);

/**
 * `new URL` cannot hold a comma-separated seed list in the authority, so the
 * document-engine URI is split by hand.
 */
function parseDocumentUri(raw: string, meta: EngineModule, t: T): ParseConnectionStringResult {
  const genericError = t('lib.connection.string.parseFailed');
  const scheme = schemeOf(raw);
  const rest = raw.slice(scheme.length + 3);
  const authorityEnd = rest.search(/[/?]/);
  const authority = authorityEnd === -1 ? rest : rest.slice(0, authorityEnd);
  const tail = authorityEnd === -1 ? '' : rest.slice(authorityEnd);

  const at = authority.lastIndexOf('@');
  const userinfo = at === -1 ? '' : authority.slice(0, at);
  const hostList = (at === -1 ? authority : authority.slice(at + 1)).split(',');
  const colon = userinfo.indexOf(':');
  const username = decodeComponent(colon === -1 ? userinfo : userinfo.slice(0, colon));
  const password = colon === -1 ? '' : decodeComponent(userinfo.slice(colon + 1));

  const srv = scheme.endsWith('+srv');
  const endpoints = hostList.map(parseEndpoint);
  if (endpoints.some((e) => e === null)) return { ok: false, error: genericError };
  const [first, ...others] = endpoints as { host: string; port: number | null }[];
  if (srv) {
    if (first.port !== null || others.length > 0) {
      return { ok: false, error: t('lib.connection.string.singleHostSrv', { scheme }) };
    }
  }
  const port = first.port ?? meta.defaultPort;
  if (port < 1 || port > 65535) return { ok: false, error: genericError };

  const queryStart = tail.indexOf('?');
  const path = queryStart === -1 ? tail : tail.slice(0, queryStart);
  const query = new URLSearchParams(queryStart === -1 ? '' : tail.slice(queryStart + 1));
  const database = decodeComponent(path.replace(/^\/+/, '').split('/')[0] ?? '');

  const params: Record<string, string> = {};
  if (srv) params.srv = 'true';
  if (others.length > 0) {
    params.hosts = others
      .map((e) => `${e.host.includes(':') ? `[${e.host}]` : e.host}:${e.port ?? meta.defaultPort}`)
      .join(',');
  }

  const queryParams = new Map(
    meta.connectionParams
      .filter((spec) => spec.key !== 'srv' && spec.key !== 'hosts')
      .map((spec) => [spec.key.toLowerCase(), spec] as const),
  );
  const tls = new Map<string, string>();
  const ignoredOptions: string[] = [];
  for (const [key, value] of query) {
    const lower = key.toLowerCase();
    if (TLS_KEYS.has(lower)) {
      tls.set(lower, value.trim().toLowerCase());
      continue;
    }
    if (IGNORED_KEYS.has(lower)) {
      ignoredOptions.push(key);
      continue;
    }
    const spec = queryParams.get(lower);
    if (!spec) {
      return {
        ok: false,
        error: t('lib.connection.string.unsupportedOption', { key }),
      };
    }
    if (spec.kind === 'boolean') {
      if (!BOOLEAN_PARAMS_FALSE.has(value.toLowerCase()) && value !== '') params[spec.key] = 'true';
    } else if (value !== '') {
      params[spec.key] = value;
    }
  }

  return {
    ok: true,
    empty: false,
    value: {
      dialect: meta.id,
      host: first.host,
      port,
      username,
      password,
      database,
      sslMode: documentSslMode(tls, srv, first.host),
      params,
    },
    ...(ignoredOptions.length > 0 ? { ignoredOptions } : {}),
  };
}

function parseEndpoint(entry: string): { host: string; port: number | null } | null {
  const trimmed = entry.trim();
  if (!trimmed) return null;
  const bracketed = trimmed.match(/^\[([^\]]+)\](?::(\d+))?$/);
  if (bracketed) {
    return { host: bracketed[1], port: bracketed[2] ? Number(bracketed[2]) : null };
  }
  const colon = trimmed.lastIndexOf(':');
  if (colon === -1) return { host: trimmed, port: null };
  const port = trimmed.slice(colon + 1);
  if (!/^\d+$/.test(port)) return null;
  const host = trimmed.slice(0, colon);
  return host ? { host: decodeComponent(host), port: Number(port) } : null;
}

function documentSslMode(tls: Map<string, string>, srv: boolean, host: string): SslMode {
  const flag = tls.get('tls') ?? tls.get('ssl');
  if (flag === 'false') return 'disabled';
  if (flag === 'true') {
    return tls.get('tlsallowinvalidcertificates') === 'true' ? 'require' : 'enabled';
  }
  // Atlas (SRV) clusters only accept TLS.
  return srv ? 'enabled' : defaultSslForHost(host);
}

function unwrapIpv6Host(host: string): string {
  if (host.startsWith('[') && host.endsWith(']')) {
    return host.slice(1, -1);
  }
  return host;
}

function schemeOf(raw: string): string {
  const idx = raw.indexOf('://');
  if (idx <= 0) return '';
  return raw.slice(0, idx).toLowerCase();
}

function decodeComponent(value: string): string {
  if (!value) return '';
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function sslModeFromParams(params: URLSearchParams, host: string): SslMode {
  const sslmode = params.get('sslmode')?.trim().toLowerCase();
  if (sslmode === 'disable' || sslmode === 'disabled') return 'disabled';
  if (
    sslmode === 'require' ||
    sslmode === 'allow' ||
    sslmode === 'prefer'
  ) {
    return 'require';
  }
  if (sslmode === 'verify-ca' || sslmode === 'verify-full') return 'enabled';

  const ssl = params.get('ssl')?.trim().toLowerCase();
  if (ssl === 'true' || ssl === '1' || ssl === 'require') return 'require';
  if (ssl === 'false' || ssl === '0' || ssl === 'disable') return 'disabled';

  return defaultSslForHost(host);
}
