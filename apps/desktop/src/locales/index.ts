import type { Locale, Translation } from '@db/i18n';
import { commonCatalogs } from '@db/i18n/catalogs';
import { enApp } from './en';
import { esApp } from './es';
import { ptBRApp } from './pt-BR';

export const en = { common: commonCatalogs.en, ...enApp } as const;

export type DesktopMessages = typeof en;

export const desktopCatalogs: Record<Locale, Translation<DesktopMessages>> = {
  en,
  'pt-BR': { common: commonCatalogs['pt-BR'], ...ptBRApp },
  es: { common: commonCatalogs.es, ...esApp },
};
