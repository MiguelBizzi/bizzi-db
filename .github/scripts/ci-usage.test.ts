import { expect, test } from 'bun:test';
import { listRate, summarize, type Job } from './ci-usage';

function job({ seconds = 60, ...rest }: Partial<Job> & { seconds?: number }): Job {
  const start = Date.parse('2026-12-01T00:00:00Z');
  return {
    workflow: 'test',
    event: 'push',
    name: 'unit',
    labels: ['ubuntu-latest'],
    startedAt: new Date(start).toISOString(),
    completedAt: new Date(start + seconds * 1000).toISOString(),
    conclusion: 'success',
    ...rest,
  };
}

test('uses the list price of each standard runner', () => {
  expect(listRate(['ubuntu-22.04'])).toBe(0.006);
  expect(listRate(['windows-latest'])).toBe(0.01);
  expect(listRate(['macos-15-intel'])).toBe(0.062);
});

test('does not guess the price of an unknown runner', () => {
  expect(listRate(['big-runner-16-cores'])).toBeNull();
  expect(listRate(['ubuntu-latest-16-cores'])).toBeNull();
});

test('rounds every job up to a whole minute', () => {
  const [row] = summarize([job({ seconds: 5 }), job({ seconds: 61 })]);
  expect(row.count).toBe(2);
  expect(row.billedMinutes).toBe(3);
  expect(row.listCost).toBeCloseTo(0.018);
});

test('ignores skipped jobs', () => {
  expect(summarize([job({ conclusion: 'skipped' })])).toEqual([]);
});

test('puts the most expensive job first', () => {
  const rows = summarize([job({ name: 'unit' }), job({ name: 'build (macos)', labels: ['macos-15-intel'] })]);
  expect(rows.map((row) => row.name)).toEqual(['build (macos)', 'unit']);
});
