import { commands } from './commands';
import { menu } from './menu';
import { palette } from './palette';
import { settings } from './settings';

export const enApp = { commands, menu, palette, settings } as const;
