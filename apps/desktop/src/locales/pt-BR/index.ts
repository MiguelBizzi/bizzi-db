import type { Translation } from '@db/i18n';
import type { enApp } from '../en';
import { commands } from './commands';
import { errors } from './errors';
import { lib } from './lib';
import { menu } from './menu';
import { palette } from './palette';
import { settings } from './settings';

export const ptBRApp = { commands, errors, lib, menu, palette, settings } satisfies Translation<typeof enApp>;
