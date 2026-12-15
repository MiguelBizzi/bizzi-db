import type { Translation } from '@db/i18n';
import type { enApp } from '../en';
import { settings } from './settings';

export const ptBRApp = { settings } satisfies Translation<typeof enApp>;
