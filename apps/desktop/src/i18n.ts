import type { Translator } from '@db/i18n';
import { createI18n } from '@db/i18n/react';
import { desktopCatalogs, type DesktopMessages } from './locales';

export const { I18nProvider, useI18n, translatorFor } = createI18n<DesktopMessages>(desktopCatalogs);

export type T = Translator<DesktopMessages>['t'];

export const tEn: T = translatorFor('en').t;
