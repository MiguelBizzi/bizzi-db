import { describe, expect, test } from 'bun:test';
import type { ColumnDefinition } from '../types';
import { keyStillIdentifies, primaryKeyColumns, rowKeyEntries, rowKeyLabel, rowKeyOf, rowKeyText } from './rowKey';

const column = (name: string, isPrimary = false): ColumnDefinition => ({ name, type: 'int4', isPrimary });
const single = { columns: [column('id', true), column('name')] };
const composite = { columns: [column('order_id', true), column('product_id', true), column('qty')] };
const keyless = { columns: [column('id'), column('name')] };

describe('primaryKeyColumns', () => {
  test('lists every key column', () => {
    expect(primaryKeyColumns(single)).toEqual(['id']);
    expect(primaryKeyColumns(composite)).toEqual(['order_id', 'product_id']);
  });

  test('never guesses a key from a column named id', () => {
    expect(primaryKeyColumns(keyless)).toEqual([]);
    expect(primaryKeyColumns(undefined)).toEqual([]);
  });
});

describe('rowKeyOf', () => {
  test('is the bare value of a one-column key', () => {
    expect(rowKeyOf(['id'], { id: 7, name: 'Ada' })).toBe(7);
  });

  test('holds every value of a composite key by name', () => {
    expect(rowKeyOf(['order_id', 'product_id'], { order_id: 1, product_id: 2, qty: 3 })).toEqual({
      order_id: 1,
      product_id: 2,
    });
  });

  test('is undefined when the row cannot be identified', () => {
    expect(rowKeyOf([], { id: 1 })).toBeUndefined();
    expect(rowKeyOf(['order_id', 'product_id'], { order_id: 1 })).toBeUndefined();
  });
});

describe('rowKeyText', () => {
  test('is the plain text of a one-column key', () => {
    expect(rowKeyText(7)).toBe('7');
    expect(rowKeyText('a')).toBe('a');
  });

  test('tells apart rows that share part of a composite key', () => {
    const text = (order_id: unknown, product_id: unknown) => rowKeyText({ order_id, product_id });
    expect(text(1, 2)).not.toBe(text(1, 3));
    expect(text('1,2', '3')).not.toBe(text('1', '2,3'));
    expect(text(1, 2)).toBe(text(1, 2));
  });
});

describe('rowKeyEntries', () => {
  test('pairs each key column with its value', () => {
    expect(rowKeyEntries(single, 7)).toEqual([['id', 7]]);
    expect(rowKeyEntries(composite, { order_id: 1, product_id: 2 })).toEqual([
      ['order_id', 1],
      ['product_id', 2],
    ]);
  });

  test('keeps an object value of a one-column key whole', () => {
    expect(rowKeyEntries(single, { a: 1 })).toEqual([['id', { a: 1 }]]);
  });

  test('is null when the key does not cover the table key', () => {
    expect(rowKeyEntries(keyless, 1)).toBeNull();
    expect(rowKeyEntries(undefined, 1)).toBeNull();
    expect(rowKeyEntries(single, null)).toBeNull();
    expect(rowKeyEntries(composite, 1)).toBeNull();
    expect(rowKeyEntries(composite, { order_id: 1 })).toBeNull();
    expect(rowKeyEntries(composite, { order_id: 1, product_id: null })).toBeNull();
  });
});

describe('rowKeyLabel', () => {
  test('names every key column', () => {
    expect(rowKeyLabel(single, 7, String)).toBe('id = 7');
    expect(rowKeyLabel(composite, { order_id: 1, product_id: 2 }, String)).toBe('order_id = 1, product_id = 2');
  });

  test('is the value alone when the table has no key', () => {
    expect(rowKeyLabel(keyless, 7, String)).toBe('7');
  });
});

describe('keyStillIdentifies', () => {
  const both = { order_id: 1, product_id: 2 };

  test('while the table keeps the key the row was read with', () => {
    expect(keyStillIdentifies(single, ['id'], 7)).toBe(true);
    expect(keyStillIdentifies(composite, ['order_id', 'product_id'], both)).toBe(true);
  });

  test('a document id is an object under a one-column key', () => {
    const collection = { columns: [column('_id', true)] };
    expect(keyStillIdentifies(collection, ['_id'], { t: 'objectId', v: 'a' })).toBe(true);
  });

  test('not for a row read before the table had a key, or after it lost it', () => {
    expect(keyStillIdentifies(single, [], undefined)).toBe(false);
    expect(keyStillIdentifies(keyless, ['id'], 7)).toBe(false);
  });

  test('not for a null key', () => {
    expect(keyStillIdentifies(single, ['id'], null)).toBe(false);
    expect(keyStillIdentifies(composite, ['order_id', 'product_id'], { order_id: 1, product_id: null })).toBe(false);
  });

  test('not once the key is made of other columns', () => {
    expect(keyStillIdentifies(composite, ['order_id'], 1)).toBe(false);
    expect(keyStillIdentifies({ columns: [column('order_id', true)] }, ['order_id', 'product_id'], both)).toBe(false);
    expect(keyStillIdentifies({ columns: [column('id'), column('code', true)] }, ['id'], 7)).toBe(false);
  });
});
