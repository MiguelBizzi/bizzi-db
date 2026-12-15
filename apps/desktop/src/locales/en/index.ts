import { activity } from './activity';
import { commands } from './commands';
import { connection } from './connection';
import { dataExport } from './export';
import { errors } from './errors';
import { lib } from './lib';
import { menu } from './menu';
import { palette } from './palette';
import { pending } from './pending';
import { settings } from './settings';
import { shell } from './shell';
import { table } from './table';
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
  pending,
  settings,
  shell,
  table,
  ui,
  whatsNew,
} as const;
