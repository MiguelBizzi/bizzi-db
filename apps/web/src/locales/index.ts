import type { Locale, Translation } from '@db/i18n';
import { commonCatalogs } from '@db/i18n/catalogs';
import { enWeb } from './en';
import { esWeb } from './es';
import { ptBRWeb } from './pt-BR';

export const en = { common: commonCatalogs.en, ...enWeb } as const;

export type WebMessages = typeof en;

export const webCatalogs: Record<Locale, Translation<WebMessages>> = {
  en,
  'pt-BR': { common: commonCatalogs['pt-BR'], ...ptBRWeb },
  es: { common: commonCatalogs.es, ...esWeb },
};
