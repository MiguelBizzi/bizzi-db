import type { Environment } from '@db/shared';

const BADGES: Record<Environment, { label: string; className: string }> = {
  production: { label: 'PROD', className: 'bg-rose-500/10 text-rose-400 border-rose-500/30' }, // i18n-ignore: same in every language
  staging: { label: 'staging', className: 'bg-amber-500/10 text-amber-400 border-amber-500/30' }, // i18n-ignore: stored value, shown as before
  development: { label: 'development', className: 'bg-blue-500/10 text-blue-400 border-blue-500/30' }, // i18n-ignore: stored value, shown as before
};

export function environmentBadge(environment: Environment): { label: string; className: string } {
  return BADGES[environment] ?? BADGES.development;
}
