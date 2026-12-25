import type { Translation } from '@db/i18n';
import type { enApp } from '../en';
import { activity } from './activity';
import { app } from './app';
import { commands } from './commands';
import { connection } from './connection';
import { document } from './document';
import { dataExport } from './export';
import { editor } from './editor';
import { errors } from './errors';
import { dataImport } from './import';
import { lib } from './lib';
import { menu } from './menu';
import { metrics } from './metrics';
import { outcome } from './outcome';
import { palette } from './palette';
import { pending } from './pending';
import { platform } from './platform';
import { routine } from './routine';
import { schema } from './schema';
import { settings } from './settings';
import { shell } from './shell';
import { table } from './table';
import { ui } from './ui';
import { viewDesigner } from './viewDesigner';
import { warning } from './warning';
import { whatsNew } from './whatsNew';

export const ptBRApp = {
  activity,
  app,
  commands,
  connection,
  document,
  editor,
  errors,
  export: dataExport,
  import: dataImport,
  lib,
  menu,
  metrics,
  outcome,
  palette,
  pending,
  platform,
  routine,
  schema,
  settings,
  shell,
  table,
  ui,
  viewDesigner,
  warning,
  whatsNew,
} satisfies Translation<typeof enApp>;
