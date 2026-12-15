import type { Translation } from '@db/i18n';
import type { enApp } from '../en';
import { commands } from './commands';
import { menu } from './menu';
import { palette } from './palette';
import { settings } from './settings';

export const esApp = { commands, menu, palette, settings } satisfies Translation<typeof enApp>;
