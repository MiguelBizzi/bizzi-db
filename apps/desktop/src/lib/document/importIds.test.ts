import { expect, test } from 'bun:test';
import { firstImportId, objectIdPrefix } from './importIds';

test('the prefix holds the time, so the ids sort and date like the server would expect', () => {
  const prefix = objectIdPrefix(new Date('2026-01-31T10:00:00Z'));
  expect(prefix).toMatch(/^[0-9a-f]{18}$/);
  expect(parseInt(prefix.slice(0, 8), 16)).toBe(Date.parse('2026-01-31T10:00:00Z') / 1000);
  expect(objectIdPrefix(new Date(0)).slice(0, 8)).toBe('00000000');
  expect(objectIdPrefix()).not.toBe(objectIdPrefix());
});

test('a document keeps its id after the ones before it are stored', () => {
  const prefix = 'a'.repeat(18);
  const counter = (id: string) => parseInt(id.slice(18), 16);
  const all = firstImportId(prefix, 2500);
  expect(all).toHaveLength(24);
  expect(counter(firstImportId(prefix, 1001))).toBe(counter(all) + 1499);
  expect(firstImportId(prefix, 1)).toBe(`${prefix}ffffff`);
});
