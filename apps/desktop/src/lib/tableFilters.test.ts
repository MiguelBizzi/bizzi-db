import { describe, expect, test } from 'bun:test';
import type { FilterClause } from '../types';
import {
  activeFilters,
  applySearch,
  applySort,
  applyTableView,
  createDefaultFilter,
  filtersKey,
  DEFAULT_FILTER_OPERATOR,
  filterRuleFieldsClass,
  isFilterIncomplete,
  setFilterEnabled,
} from './tableFilters';
import { SEARCH_DEBOUNCE_MS } from './useDebouncedValue';

const rows = [
  { id: 1, name: 'Ada', role: 'admin', age: 30 },
  { id: 2, name: 'Alan', role: 'staff', age: 40 },
  { id: 3, name: 'Grace', role: null, age: 35 },
];

function filter(
  extras: Partial<FilterClause> & Pick<FilterClause, 'column' | 'operator'>
): FilterClause {
  return {
    id: extras.id ?? 'f1',
    value: extras.value ?? '',
    enabled: extras.enabled ?? true,
    ...extras,
  };
}

describe('createDefaultFilter', () => {
  test('creates a filter row with equals pre-selected', () => {
    expect(createDefaultFilter('email', 'f_1')).toEqual({
      id: 'f_1',
      column: 'email',
      operator: '=',
      value: '',
      enabled: true,
    });
  });

  test('defaults the operator to equals', () => {
    expect(DEFAULT_FILTER_OPERATOR).toBe('=');
  });
});

describe('SEARCH_DEBOUNCE_MS', () => {
  test('stays in the 300–500ms responsive range', () => {
    expect(SEARCH_DEBOUNCE_MS).toBeGreaterThanOrEqual(300);
    expect(SEARCH_DEBOUNCE_MS).toBeLessThanOrEqual(500);
  });
});

describe('applySearch', () => {
  test('matches any column case-insensitively and ignores empty terms', () => {
    expect(applySearch(rows, 'ada').map((row) => row.id)).toEqual([1]);
    expect(applySearch(rows, '')).toEqual(rows);
  });
});

describe('activeFilters', () => {
  test('keeps enabled rules that are complete, in order', () => {
    const rules = [
      filter({ id: 'a', column: 'id', operator: '=', value: '4477' }),
      filter({ id: 'b', column: 'role', operator: 'IS NULL' }),
      filter({ id: 'c', column: 'role', operator: 'IS NOT NULL' }),
    ];
    expect(activeFilters(rules).map((rule) => rule.id)).toEqual(['a', 'b', 'c']);
  });

  test('drops disabled rules and rules still missing a value', () => {
    const rules = [
      filter({ id: 'off', column: 'name', operator: '=', value: 'Ada', enabled: false }),
      filter({ id: 'blank', column: 'name', operator: '=', value: '' }),
      filter({ id: 'on', column: 'role', operator: '=', value: 'admin' }),
    ];
    expect(activeFilters(rules).map((rule) => rule.id)).toEqual(['on']);
    expect(activeFilters(setFilterEnabled(rules, 'off', true)).map((rule) => rule.id)).toEqual([
      'off',
      'on',
    ]);
    expect(activeFilters(setFilterEnabled(rules, 'on', false))).toEqual([]);
  });
});

describe('filtersKey', () => {
  test('is the same for the same conditions whatever the rule ids', () => {
    const a = [filter({ id: 'x', column: 'id', operator: '=', value: '1' })];
    const b = [filter({ id: 'y', column: 'id', operator: '=', value: '1' })];
    expect(filtersKey(a)).toBe(filtersKey(b));
  });

  test('changes when a column, operator or value changes', () => {
    const base = filter({ column: 'id', operator: '=', value: '1' });
    const keys = new Set([
      filtersKey([base]),
      filtersKey([{ ...base, column: 'age' }]),
      filtersKey([{ ...base, operator: '>' }]),
      filtersKey([{ ...base, value: '2' }]),
      filtersKey([]),
    ]);
    expect(keys.size).toBe(5);
  });
});

describe('setFilterEnabled', () => {
  test('toggles a rule without dropping it or changing its condition', () => {
    const clauses = [
      filter({ id: 'keep', column: 'name', operator: '=', value: 'Ada' }),
      filter({ id: 'pause', column: 'role', operator: '=', value: 'staff' }),
    ];
    const paused = setFilterEnabled(clauses, 'pause', false);
    expect(paused).toHaveLength(2);
    expect(paused[1]).toEqual({
      id: 'pause',
      column: 'role',
      operator: '=',
      value: 'staff',
      enabled: false,
    });
    expect(paused[0].enabled).toBe(true);
    expect(setFilterEnabled(paused, 'pause', true)[1].enabled).toBe(true);
  });
});

describe('filterRuleFieldsClass', () => {
  test('dims deactivated rules and leaves active rules at full opacity', () => {
    expect(filterRuleFieldsClass(true)).not.toContain('opacity-50');
    expect(filterRuleFieldsClass(false)).toContain('opacity-50');
  });
});

describe('applySort / applyTableView', () => {
  test('sorts and searches the rows already loaded', () => {
    expect(applySort(rows, { column: 'name', direction: 'ASC' }).map((r) => r.name)).toEqual([
      'Ada',
      'Alan',
      'Grace',
    ]);
    expect(applySort(rows, { column: 'age', direction: 'DESC' }).map((r) => r.age)).toEqual([40, 35, 30]);
    expect(
      applyTableView(rows, {
        searchTerm: 'a',
        sort: { column: 'name', direction: 'DESC' },
      }).map((r) => r.name)
    ).toEqual(['Grace', 'Alan', 'Ada']);
  });

  test('search and sort read cells through the codec', () => {
    const boxed = [
      { id: 1, v: { n: 2, label: 'two' } },
      { id: 2, v: { n: 10, label: 'ten' } },
      { id: 3, v: { n: -1, label: 'none' } },
    ];
    const codec = {
      searchText: (value: unknown) => (value as { label?: string })?.label ?? '',
      sortKey: (value: unknown) => {
        const n = (value as { n: number }).n;
        return n < 0 ? null : n;
      },
    };
    expect(applySearch(boxed, 'te', codec).map((r) => r.id)).toEqual([2]);
    expect(applySort(boxed, { column: 'v', direction: 'ASC' }, codec).map((r) => r.id)).toEqual([3, 1, 2]);
    expect(applySort(boxed, { column: 'v', direction: 'DESC' }, codec).map((r) => r.id)).toEqual([2, 1, 3]);
    expect(
      applyTableView(boxed, { searchTerm: 'o', sort: { column: 'v', direction: 'DESC' } }, codec).map((r) => r.id)
    ).toEqual([1, 3]);
  });

  test('null cells sort by the key the codec gives them', () => {
    const withNull = [
      { id: 1, v: 9 },
      { id: 2, v: null },
      { id: 3, v: 1 },
    ];
    const codec = { sortKey: (value: unknown) => (value === null ? 5 : (value as number)) };
    expect(applySort(withNull, { column: 'v', direction: 'ASC' }, codec).map((r) => r.id)).toEqual([3, 2, 1]);
  });
});

describe('applySort with nulls', () => {
  const sorted = (values: (number | null)[], direction: 'ASC' | 'DESC') =>
    applySort(
      values.map((v) => ({ v })),
      { column: 'v', direction },
    ).map((row) => row.v);

  // A negative number: `null < -1` is false, so only the null branches give this order.
  test.each([[[null, -1]], [[-1, null]]])('puts nulls first ascending and last descending: %p', (values) => {
    expect(sorted(values, 'ASC')).toEqual([null, -1]);
    expect(sorted(values, 'DESC')).toEqual([-1, null]);
  });
});

describe('isFilterIncomplete', () => {
  test('flags a rule that needs a value but has none', () => {
    expect(isFilterIncomplete(filter({ column: 'role', operator: '=' }))).toBe(true);
    expect(isFilterIncomplete(filter({ column: 'role', operator: 'IN', value: '' }))).toBe(true);
  });

  test('accepts rules with a value and value-less operators', () => {
    expect(isFilterIncomplete(filter({ column: 'role', operator: '=', value: 'admin' }))).toBe(false);
    expect(isFilterIncomplete(filter({ column: 'role', operator: 'IS NULL' }))).toBe(false);
    expect(isFilterIncomplete(filter({ column: 'role', operator: 'IS NOT NULL' }))).toBe(false);
  });

  test('judges a disabled rule by its content, not its switch', () => {
    expect(isFilterIncomplete(filter({ column: 'role', operator: '=', enabled: false }))).toBe(true);
  });
});
