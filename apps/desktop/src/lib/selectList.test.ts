import { describe, expect, test } from 'bun:test';
import { groupedRows, highlightedIndex, highlightTarget, matchingOptions, rowsInView, scrollTopToReveal } from './selectList';

const option = (value: string, group?: string) => ({ value, group });

describe('groupedRows', () => {
  test('puts a heading before the first option of each group', () => {
    expect(groupedRows([option('default'), option('a', 'Bundled'), option('b', 'Bundled'), option('c', 'Installed')])).toEqual([
      { index: 0 },
      { heading: 'Bundled' },
      { index: 1 },
      { index: 2 },
      { heading: 'Installed' },
      { index: 3 },
    ]);
  });

  test('adds nothing to a plain list', () => {
    expect(groupedRows([option('a'), option('b')])).toEqual([{ index: 0 }, { index: 1 }]);
  });
});

describe('rowsInView', () => {
  const list = { rowCount: 500, rowHeight: 28, viewportHeight: 224 };

  test('holds the rows on screen and some around them', () => {
    expect(rowsInView({ ...list, scrollTop: 0 })).toEqual({ start: 0, end: 18 });
    expect(rowsInView({ ...list, scrollTop: 2800 })).toEqual({ start: 90, end: 118 });
  });

  test('stops at the last row', () => {
    expect(rowsInView({ ...list, scrollTop: 500 * 28 - 224 })).toEqual({ start: 482, end: 500 });
  });

  test('never starts past a list that a search made shorter', () => {
    const { start, end } = rowsInView({ ...list, rowCount: 3, scrollTop: 9000 });
    expect(start).toBeLessThanOrEqual(end);
    expect(end).toBe(3);
  });
});

describe('scrollTopToReveal', () => {
  const list = { rowHeight: 28, viewportHeight: 224 };

  test('leaves a visible row where it is', () => {
    expect(scrollTopToReveal(3, { ...list, scrollTop: 28 })).toBe(28);
  });

  test('scrolls just enough up or down', () => {
    expect(scrollTopToReveal(2, { ...list, scrollTop: 280 })).toBe(56);
    expect(scrollTopToReveal(20, { ...list, scrollTop: 0 })).toBe(21 * 28 - 224);
  });
});

describe('highlightTarget', () => {
  test('moves one option and stops at the ends', () => {
    expect(highlightTarget('ArrowDown', 1, 3)).toBe(2);
    expect(highlightTarget('ArrowDown', 2, 3)).toBe(2);
    expect(highlightTarget('ArrowUp', 0, 3)).toBe(0);
  });

  test('starts at the first option when none is highlighted', () => {
    expect(highlightTarget('ArrowDown', -1, 3)).toBe(0);
    expect(highlightTarget('ArrowUp', -1, 3)).toBe(0);
  });

  test('ignores other keys and an empty list', () => {
    expect(highlightTarget('Home', 1, 3)).toBeNull();
    expect(highlightTarget('ArrowDown', -1, 0)).toBeNull();
  });
});

describe('matchingOptions', () => {
  const values = (query: string, options: Parameters<typeof matchingOptions>[0]) =>
    matchingOptions(options, query).map((candidate) => candidate.value);

  test('matches the label or the value, ignoring case and outer spaces', () => {
    const options = [
      { value: 'int8', label: 'Big integer' },
      { value: 'text', label: 'Text' },
    ];
    expect(values(' BIG ', options)).toEqual(['int8']);
    expect(values('int8', options)).toEqual(['int8']);
    expect(values('  ', options)).toEqual(['int8', 'text']);
  });

  test('looks only at the search text of an option that has one', () => {
    const options = [
      { value: 'system:Menlo', label: 'Menlo', searchText: 'Menlo' },
      { value: 'system:Arial', label: 'Arial', searchText: 'Arial' },
    ];
    expect(values('system', options)).toEqual([]);
    expect(values('m', options)).toEqual(['system:Menlo']);
  });
});

describe('highlightedIndex', () => {
  const bundled = [option(''), option('inter')];
  const menlo = option('system:Menlo');

  test('stays on the same option when the list grows while open', () => {
    expect(highlightedIndex([...bundled, menlo], 'system:Menlo', '')).toBe(2);
    expect(highlightedIndex([...bundled, option('system:Arial'), option('system:Courier'), menlo], 'system:Menlo', '')).toBe(4);
  });

  test('is the first match of a search until the user moves it', () => {
    expect(highlightedIndex([option('a'), option('b')], null, 'x')).toBe(0);
    expect(highlightedIndex([option('a'), option('b')], 'b', 'x')).toBe(1);
    expect(highlightedIndex([], null, 'x')).toBe(-1);
  });

  test('is nothing when the option is gone and nothing was typed', () => {
    expect(highlightedIndex(bundled, 'system:Gone', ' ')).toBe(-1);
    expect(highlightedIndex(bundled, null, '')).toBe(-1);
  });
});
