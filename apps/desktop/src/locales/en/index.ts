import { activity } from './activity';
import { commands } from './commands';
import { connection } from './connection';
import { dataExport } from './export';
import { errors } from './errors';
import { lib } from './lib';
import { menu } from './menu';
import { palette } from './palette';
import { settings } from './settings';
import { shell } from './shell';
import { ui } from './ui';
import { whatsNew } from './whatsNew';

export const enApp = {
  activity,
  commands,
  connection,
  errors,
  export: dataExport,
  lib,
  menu,
  palette,
  settings,
  shell,
  ui,
  whatsNew,
} as const;
