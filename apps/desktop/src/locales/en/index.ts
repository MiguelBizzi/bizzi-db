import { commands } from './commands';
import { errors } from './errors';
import { lib } from './lib';
import { menu } from './menu';
import { palette } from './palette';
import { settings } from './settings';
import { shell } from './shell';
import { ui } from './ui';

export const enApp = { commands, errors, lib, menu, palette, settings, shell, ui } as const;
