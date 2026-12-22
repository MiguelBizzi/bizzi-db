import type { DialectMeta } from './index';

/**
 * The shared pooler's transaction mode has no prepared statements, and every pooler connection
 * names its project in the user (`<role>.<ref>`). The dedicated pooler on 6543 has neither limit.
 */
function endpointIssue({ host, port, user }: { host: string; port: number; user: string }) {
  if (!host.toLowerCase().endsWith('.pooler.supabase.com')) return null;
  if (port === 6543) return 'transactionPooler';
  return user.includes('.') ? null : 'poolerUser';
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
    hostSuffixes: ['supabase.co', 'supabase.com'],
    endpointIssue,
    capabilities: {
      ...postgres.capabilities,
      rowSecurity: true,
      publications: true,
      platformOverview: true,
    },
  };
}
