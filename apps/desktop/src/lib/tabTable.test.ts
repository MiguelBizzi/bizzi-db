import { describe, expect, test } from 'bun:test';
import type { TableSchema } from '../types';
import { tabTable } from './tabTable';

const table = (schema: string, name: string) => ({ id: `${schema}.${name}`, schema, name }) as TableSchema;
const publicUsers = table('public', 'users');
const authUsers = table('auth', 'users');
const orders = table('public', 'orders');
const tables = [authUsers, publicUsers, orders];

describe('tabTable', () => {
  test('finds the table by id among same-named ones, whatever the order', () => {
    const tab = { tableId: 'public.users', tableName: 'users', title: 'users' };
    expect(tabTable(tables, tab)).toBe(publicUsers);
    expect(tabTable([...tables].reverse(), tab)).toBe(publicUsers);
  });

  test('never falls back to a name when the id is gone', () => {
    const tab = { tableId: 'public.users', tableName: 'users', title: 'users' };
    expect(tabTable([authUsers, orders], tab)).toBeUndefined();
  });

  test('an old tab without an id opens by the only table with its name, for every engine', () => {
    for (const schema of ['public', 'shop', 'dbo']) {
      const only = table(schema, 'orders');
      expect(tabTable([only, authUsers], { tableName: 'orders', title: 'My orders' })).toBe(only);
      expect(tabTable([only, authUsers], { title: 'orders' })).toBe(only);
    }
  });

  test('an old tab whose name several tables share opens none', () => {
    expect(tabTable(tables, { tableName: 'users', title: 'users' })).toBeUndefined();
  });

  test('a renamed tab is not matched by its new title', () => {
    expect(tabTable(tables, { tableName: 'gone', title: 'orders' })).toBeUndefined();
  });
});
