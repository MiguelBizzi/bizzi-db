import { describe, expect, test } from 'bun:test';
import { databaseMetrics } from './databaseMetrics';

const table = { isView: false };
const view = { isView: true };

describe('databaseMetrics', () => {
  test('passes through what the server reported', () => {
    expect(databaseMetrics({ activeConnections: 7, totalSizeMb: 12.5, tables: [table, view] })).toEqual({
      activeConnections: 7,
      totalSizeMb: 12.5,
      objectCount: 2,
    });
  });

  test('a zero connection count is unknown, since the app itself holds a connection', () => {
    expect(databaseMetrics({ activeConnections: 0, totalSizeMb: 1, tables: [] }).activeConnections).toBeNull();
  });

  test('a zero size is unknown when the database holds tables', () => {
    expect(databaseMetrics({ activeConnections: 1, totalSizeMb: 0, tables: [table] }).totalSizeMb).toBeNull();
  });

  test('a zero size is real when there is nothing to store', () => {
    expect(databaseMetrics({ activeConnections: 1, totalSizeMb: 0, tables: [] }).totalSizeMb).toBe(0);
    expect(databaseMetrics({ activeConnections: 1, totalSizeMb: 0, tables: [view] }).totalSizeMb).toBe(0);
  });
});
