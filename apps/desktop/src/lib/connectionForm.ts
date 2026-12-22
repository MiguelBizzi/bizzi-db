import { engineMeta, type EndpointIssue, type EngineModule } from '@db/database';
import { tEn, type T } from '../i18n';
import type {
  ConnectionProfile,
  DatabaseDialect,
  Environment,
  SaveConnectionInput,
  SshAuthMethod,
  SslMode,
} from '../types';
import type { Platform } from './commands/accelerator';
import { currentPlatform } from './commands/shortcutLabel';
import { defaultSslForHost } from './connectionSecurity';
import { secretStoreName } from './platformCopy';

export type ConnectionModalTab = 'connection' | 'security';

export type ConnectionFormField =
  | 'name'
  | 'host'
  | 'port'
  | 'databaseName'
  | 'username'
  | 'password'
  | 'poolSize'
  | 'sshHost'
  | 'sshPort'
  | 'sshUser'
  | 'sshPassword'
  | 'sshKeyPath'
  | 'sshPassphrase';

export type ConnectionFormValues = {
  dialect: DatabaseDialect;
  name: string;
  host: string;
  port: number;
  databaseName: string;
  username: string;
  password: string;
  sslMode: SslMode;
  poolSize: number;
  environment: Environment;
  folderId: string;
  sshEnabled: boolean;
  sshHost: string;
  sshPort: number;
  sshUser: string;
  sshAuth: SshAuthMethod;
  sshPassword: string;
  sshKeyPath: string;
  sshPassphrase: string;
  params: Record<string, string>;
};

export type ConnectionFormErrorOptions = {
  passwordRequired: boolean;
  keychainEnabled: boolean;
  /** Defaults to the host platform. */
  platform?: Platform;
};

const CONNECTION_TAB_FIELDS: ConnectionFormField[] = [
  'name',
  'host',
  'port',
  'databaseName',
  'username',
  'password',
  'poolSize',
];

export function defaultConnectionForm(): ConnectionFormValues {
  const host = '127.0.0.1';
  return {
    dialect: 'PostgreSQL',
    name: 'Local PostgreSQL',
    host,
    port: 5432,
    databaseName: 'postgres',
    username: 'postgres',
    password: '',
    sslMode: defaultSslForHost(host),
    poolSize: 8,
    environment: 'development',
    folderId: '',
    sshEnabled: false,
    sshHost: '',
    sshPort: 22,
    sshUser: '',
    sshAuth: 'password',
    sshPassword: '',
    sshKeyPath: '',
    sshPassphrase: '',
    params: {},
  };
}

export function connectionFormFromProfile(
  profile: ConnectionProfile
): ConnectionFormValues {
  return {
    dialect: profile.dialect,
    name: profile.name,
    host: profile.host,
    port: profile.port,
    databaseName: profile.database,
    username: profile.user,
    password: '',
    sslMode: profile.sslMode,
    poolSize: profile.poolSize,
    environment: profile.environment,
    folderId: profile.folderId ?? '',
    sshEnabled: profile.sshEnabled,
    sshHost: profile.sshHost,
    sshPort: profile.sshPort,
    sshUser: profile.sshUser,
    sshAuth: profile.sshAuth,
    sshPassword: '',
    sshKeyPath: profile.sshKeyPath ?? '',
    sshPassphrase: '',
    params: { ...(profile.params ?? {}) },
  };
}

const ENDPOINT_ISSUE_FIELDS = {
  transactionPooler: 'port',
  poolerUser: 'username',
} as const satisfies Record<EndpointIssue, ConnectionFormField>;

function endpointIssueOf(values: ConnectionFormValues): EndpointIssue | null {
  const issue = engineMeta(values.dialect)?.endpointIssue?.({
    host: values.host.trim(),
    port: values.port,
    user: values.username.trim(),
  });
  return issue ?? null;
}

/** A pasted string can cause this without the field ever being touched. */
export function endpointIssueField(values: ConnectionFormValues): ConnectionFormField | null {
  const issue = endpointIssueOf(values);
  return issue ? ENDPOINT_ISSUE_FIELDS[issue] : null;
}

export function connectionFormErrors(
  values: ConnectionFormValues,
  options: ConnectionFormErrorOptions,
  t: T = tEn
): Partial<Record<ConnectionFormField, string>> {
  const next: Partial<Record<ConnectionFormField, string>> = {};
  if (!values.name.trim()) next.name = t('connection.errors.nameRequired');
  if (!values.host.trim()) next.host = t('connection.errors.hostRequired');
  const portVisible = visibleConnectionFields(engineMeta(values.dialect), values).includes('port');
  if (portVisible && (!Number.isFinite(values.port) || values.port < 1 || values.port > 65535)) {
    next.port = t('lib.connection.portRange');
  }
  const databaseOptional = engineMeta(values.dialect)?.databaseOptional === true;
  if (!databaseOptional && !values.databaseName.trim()) next.databaseName = t('connection.errors.databaseNameRequired');
  const credentials = credentialsRequired(values.dialect);
  if (credentials && !values.username.trim()) next.username = t('connection.errors.usernameRequired');
  if (passwordRequiredFor(values.dialect, values.username) && options.passwordRequired && !values.password) {
    next.password = t('connection.errors.passwordRequired');
  }
  if (!Number.isFinite(values.poolSize) || values.poolSize < 1 || values.poolSize > 32) {
    next.poolSize = t('lib.connection.poolSizeRange');
  }
  if (values.sshEnabled) {
    if (!values.sshHost.trim()) next.sshHost = t('connection.errors.sshHostRequired');
    if (!Number.isFinite(values.sshPort) || values.sshPort < 1 || values.sshPort > 65535) {
      next.sshPort = t('lib.connection.portRange');
    }
    if (!values.sshUser.trim()) next.sshUser = t('connection.errors.sshUserRequired');
    if (values.sshAuth === 'password') {
      if (!options.keychainEnabled) {
        next.sshPassword = t('lib.connection.sshNeedsKeychain', {
          store: secretStoreName(options.platform ?? currentPlatform(), t),
        });
      } else if (options.passwordRequired && !values.sshPassword) {
        next.sshPassword = t('connection.errors.sshPasswordRequired');
      }
    } else if (!values.sshKeyPath.trim()) {
      next.sshKeyPath = t('connection.errors.sshKeyPathRequired');
    }
  }
  const issue = endpointIssueOf(values);
  if (issue) {
    next[ENDPOINT_ISSUE_FIELDS[issue]] ??= t(`lib.connection.${issue}`);
  }
  return next;
}

function newConnectionName(meta: EngineModule): string {
  return meta.defaultHost === '' ? meta.label : `Local ${meta.label}`;
}

function newConnectionSsl(meta: EngineModule, host: string): SslMode {
  if (host) return defaultSslForHost(host);
  return meta.defaultSsl ? 'require' : 'disabled';
}

function swap<V>(current: V, from: V, to: V): V {
  return current === from ? to : current;
}

/** Switching engine replaces host defaults the user has not edited. */
export function applyDialectDefaults(
  values: ConnectionFormValues,
  dialect: DatabaseDialect,
): ConnectionFormValues {
  const next = engineMeta(dialect);
  const previous = engineMeta(values.dialect);
  if (!next || !previous || dialect === values.dialect) return { ...values, dialect };
  const { host: localHost, poolSize } = defaultConnectionForm();
  // A changed port marks the address as the user's own, such as a local stack on 54322.
  const nextHost = next.defaultHost ?? localHost;
  const host = !values.host
    ? nextHost
    : values.port === previous.defaultPort
      ? swap(values.host, previous.defaultHost ?? localHost, nextHost)
      : values.host;
  return {
    ...values,
    dialect,
    host,
    sslMode: swap(values.sslMode, newConnectionSsl(previous, values.host), newConnectionSsl(next, host)),
    port: swap(values.port, previous.defaultPort, next.defaultPort),
    username: swap(values.username, previous.defaultUser, next.defaultUser),
    databaseName: swap(values.databaseName, previous.defaultDatabase, next.defaultDatabase),
    poolSize: swap(values.poolSize, previous.defaultPoolSize ?? poolSize, next.defaultPoolSize ?? poolSize),
    name: swap(values.name, newConnectionName(previous), newConnectionName(next)),
    params: {},
  };
}

export function firstTabWithErrors(
  errors: Partial<Record<ConnectionFormField, string>>
): ConnectionModalTab | null {
  const fields = Object.keys(errors) as ConnectionFormField[];
  if (fields.length === 0) return null;
  return fields.some((field) => CONNECTION_TAB_FIELDS.includes(field))
    ? 'connection'
    : 'security';
}

export function connectionFormToInput(
  values: ConnectionFormValues,
  id?: string
): SaveConnectionInput {
  const params = paramsForInput(engineMeta(values.dialect), values.params);
  return {
    ...(id ? { id } : {}),
    name: values.name.trim(),
    dialect: values.dialect,
    host: values.host.trim(),
    port: Number.isFinite(values.port) ? values.port : (engineMeta(values.dialect)?.defaultPort ?? 0),
    database: values.databaseName.trim(),
    user: values.username.trim(),
    password: values.password,
    sslMode: values.sslMode,
    poolSize: values.poolSize,
    environment: values.environment,
    folderId: values.folderId.trim() ? values.folderId : null,
    sshEnabled: values.sshEnabled,
    sshHost: values.sshHost.trim(),
    sshPort: Number.isFinite(values.sshPort) ? values.sshPort : 22,
    sshUser: values.sshUser.trim(),
    sshAuth: values.sshAuth,
    sshKeyPath: values.sshKeyPath.trim() ? values.sshKeyPath.trim() : null,
    sshPassword: values.sshPassword,
    sshPassphrase: values.sshPassphrase,
    ...(Object.keys(params).length > 0 ? { params } : {}),
  };
}

/** A document engine may run without authentication, so username and password are optional. */
export function credentialsRequired(dialect: DatabaseDialect): boolean {
  return engineMeta(dialect)?.paradigm !== 'document';
}

/** Mirrors Rust `password_required`: a document-engine user needs a password once a username is set. */
export function passwordRequiredFor(dialect: DatabaseDialect, username: string): boolean {
  return credentialsRequired(dialect) || username.trim() !== '';
}

type BaseField = Extract<
  ConnectionFormField,
  'host' | 'port' | 'databaseName' | 'username' | 'password'
>;

const BASE_FIELDS: BaseField[] = ['host', 'port', 'databaseName', 'username', 'password'];

/** SRV records carry the port, so the port input would only mislead. */
export function visibleConnectionFields(
  meta: EngineModule | undefined,
  values: Pick<ConnectionFormValues, 'params'>,
): BaseField[] {
  const hiddenBy = meta?.portHiddenBy;
  const hidePort = hiddenBy !== undefined && values.params[hiddenBy] === 'true';
  return BASE_FIELDS.filter((field) => !(field === 'port' && hidePort));
}

/** The backend rejects unknown keys, so only allowlisted non-default values are sent. */
export function paramsForInput(
  meta: EngineModule | undefined,
  params: Record<string, string>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const spec of meta?.connectionParams ?? []) {
    const value = params[spec.key];
    if (value === undefined || value === '') continue;
    if (spec.kind === 'boolean' && value !== 'true') continue;
    out[spec.key] = value;
  }
  return out;
}

export function connectionModalCopy(isEdit: boolean, t: T = tEn) {
  return isEdit
    ? {
        title: t('lib.connection.modal.editTitle'),
        submit: t('lib.connection.modal.editSubmit'),
        submitting: t('lib.connection.modal.editSubmitting'),
        passwordHint: t('lib.connection.modal.passwordHint'),
      }
    : {
        title: t('lib.connection.modal.newTitle'),
        submit: t('lib.connection.modal.newSubmit'),
        submitting: t('lib.connection.modal.newSubmitting'),
        passwordHint: undefined as string | undefined,
      };
}

export function shouldConnectAfterSave(input: { id?: string }): boolean {
  return !input.id;
}
