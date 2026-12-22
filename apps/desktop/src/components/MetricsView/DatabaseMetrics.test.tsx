import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { DatabaseSchema } from '../../types';
import { I18nProvider } from '../../i18n';
import { DatabaseMetrics } from './DatabaseMetrics';

const database: DatabaseSchema = {
  id: 'conn_1',
  name: 'shop',
  dialect: 'PostgreSQL',
  version: '',
  connectionHost: 'db.local',
  connectionPort: 5432,
  environment: 'development',
  status: 'connected',
  tables: [],
  totalSizeMb: 8,
  activeConnections: 7,
  queriesPerSecond: 0,
};

test('every number on the metrics page comes from the connected database', () => {
  const text = renderToStaticMarkup(
    <I18nProvider locale="en">
      <DatabaseMetrics database={database} />
    </I18nProvider>
  ).replace(/<[^>]*>/g, ' ');
  expect(text.match(/\d+(?:[.:]\d+)*/g)).toEqual(['5432', '7', '8.00', '0']);
});
