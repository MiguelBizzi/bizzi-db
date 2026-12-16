import type { Locale } from '../locales';
import type { Translation } from '../translator';
import { commonEn } from './en';
import { commonEs } from './es';
import { commonPtBR } from './pt-BR';

export { commonEn };

export type CommonMessages = typeof commonEn;

export const commonCatalogs: Record<Locale, Translation<CommonMessages>> = {
  en: commonEn,
  'pt-BR': commonPtBR,
  es: commonEs,
};
