import type { DialectMeta } from './index';

const isSharedPooler = (host: string) => host.toLowerCase().endsWith('.pooler.supabase.com');

/**
 * The project a shared pooler login reaches, since every project in a region has the same host, port
 * and database. `null` on any other host.
 */
export function sharedPoolerProject(host: string, user: string): string | null {
  if (!isSharedPooler(host)) return null;
  const dot = user.lastIndexOf('.');
  // A role name may contain dots; a project ref never does.
  return dot === -1 ? '' : user.slice(dot + 1);
}

/**
 * The shared pooler's transaction mode has no prepared statements, and every pooler connection
 * names its project in the user (`<role>.<ref>`). The dedicated pooler on 6543 has neither limit.
 */
function endpointIssue({ host, port, user }: { host: string; port: number; user: string }) {
  if (!isSharedPooler(host)) return null;
  if (port === 6543) return 'transactionPooler';
  return user.includes('.') ? null : 'poolerUser';
}

const PROJECT_REF = /^[a-z0-9]{20}$/;

function platformProject({ host, user }: { host: string; user: string }) {
  const address = host.toLowerCase();
  const ref = sharedPoolerProject(address, user) ?? /^db\.([^.]+)\.supabase\.co$/.exec(address)?.[1] ?? '';
  return {
    ref: PROJECT_REF.test(ref) ? ref : undefined,
    region: /^[a-z]+-\d+-([a-z]+(?:-[a-z]+)+-\d+)\.pooler\.supabase\.com$/.exec(address)?.[1],
  };
}

export function supabaseDialect(postgres: DialectMeta): DialectMeta {
  return {
    ...postgres,
    id: 'Supabase',
    label: 'Supabase',
    defaultSsl: true,
    // Empty so the form does not keep another engine's localhost.
    defaultHost: '',
    // The session pooler caps clients per project.
    defaultPoolSize: 4,
    // The three `CatalogReader`s of `SupabaseSession` in crates/supabase, one connection each.
    extraConnections: 3,
    hostSuffixes: ['supabase.co', 'supabase.com'],
    endpointIssue,
    platformProject,
    capabilities: {
      ...postgres.capabilities,
      rowSecurity: true,
      platformOverview: true,
    },
  };
}
