import { createI18n } from '@db/i18n/react';
import { webCatalogs, type WebMessages } from './locales';

export const { I18nProvider, useI18n, translatorFor } = createI18n<WebMessages>(webCatalogs);

export type { WebMessages };
