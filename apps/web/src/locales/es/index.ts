import type { Translation } from '@db/i18n';
import type { enWeb } from '../en';
import { meta } from './meta';
import { nav } from './nav';

export const esWeb = { meta, nav } satisfies Translation<typeof enWeb>;
