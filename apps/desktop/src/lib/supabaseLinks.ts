/** Everything under it is allowed by the `opener:allow-open-url` scope in `capabilities/default.json`. */
export const DASHBOARD_BASE = 'https://supabase.com/dashboard/project/';

/** Paths under a project, read from the dashboard on 2026-12-22. */
export const DASHBOARD_PAGES = {
  home: '',
  general: '/settings/general',
  addons: '/settings/addons',
  databaseSettings: '/database/settings',
  migrations: '/database/migrations',
  users: '/auth/users',
  providers: '/auth/providers',
  urlConfiguration: '/auth/url-configuration',
  emailTemplates: '/auth/templates',
  rateLimits: '/auth/rate-limits',
  mfa: '/auth/mfa',
  authHooks: '/auth/hooks',
  files: '/storage/files',
  fileSettings: '/storage/files/settings',
  filePolicies: '/storage/files/policies',
  s3: '/storage/s3',
  realtimeInspector: '/realtime/inspector',
  realtimeSettings: '/realtime/settings',
  securityAdvisor: '/advisors/security',
  performanceAdvisor: '/advisors/performance',
  roles: '/database/roles',
  observability: '/observability',
  logs: '/logs',
  infrastructure: '/settings/infrastructure',
  dataApi: '/integrations/data_api/overview',
  apiKeys: '/settings/api-keys',
  jwt: '/settings/jwt',
  vault: '/integrations/vault/overview',
  functions: '/functions',
  functionSecrets: '/functions/secrets',
  backups: '/database/backups/scheduled',
} as const;

export type DashboardPage = keyof typeof DASHBOARD_PAGES;

/** The pages about what each card of the overview shows. */
export const CARD_PAGES = {
  project: ['home', 'general', 'addons', 'databaseSettings', 'migrations'],
  security: ['securityAdvisor', 'roles'],
  performance: ['performanceAdvisor', 'observability', 'logs', 'infrastructure'],
  auth: ['users', 'providers', 'urlConfiguration', 'emailTemplates', 'rateLimits', 'mfa', 'authHooks'],
  storage: ['files', 'fileSettings', 'filePolicies', 's3'],
  realtime: ['realtimeInspector', 'realtimeSettings'],
  api: ['dataApi', 'apiKeys', 'jwt'],
  vault: ['vault'],
} as const satisfies Record<string, readonly DashboardPage[]>;

/** What a database connection cannot reach. */
export const DASHBOARD_ONLY = [
  { id: 'functions', pages: ['functions', 'functionSecrets'] },
  { id: 'apiKeys', pages: ['apiKeys'] },
  { id: 'backups', pages: ['backups'] },
  { id: 'infrastructure', pages: ['infrastructure'] },
] as const satisfies readonly { id: string; pages: readonly DashboardPage[] }[];

export function dashboardUrl(ref: string, page: DashboardPage): string {
  return `${DASHBOARD_BASE}${ref}${DASHBOARD_PAGES[page]}`;
}

export function bucketUrl(ref: string, bucketId: string): string {
  const files = dashboardUrl(ref, 'files');
  // No encoding keeps a browser from reading these as "this folder" and "the one above".
  if (bucketId === '.' || bucketId === '..') return files;
  return `${files}/buckets/${encodeURIComponent(bucketId)}`;
}

export function userUrl(ref: string, userId: string): string {
  return `${dashboardUrl(ref, 'users')}?show=${encodeURIComponent(userId)}`;
}
