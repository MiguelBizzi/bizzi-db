import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { findHardcodedCopy } from '@db/i18n/testing';

const SRC = join(import.meta.dir, '..');

const MIGRATED: string[] = ['App.tsx', 'components/', 'lib/'];

const SOURCE_FILE = /\.tsx?$/;
// Testimonials are intentionally unwired and untranslated; the changelog data is generated.
const NOT_CHECKED = /\.test\.tsx?$|^lib\/changelog\.data\.ts$|^components\/sections\/Testimonials\.tsx$/;

function sourceFiles(path: string): string[] {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path).flatMap((name) => sourceFiles(join(path, name)));
}

function offendersIn(path: string): string[] {
  return sourceFiles(path)
    .map((file) => relative(SRC, file))
    .filter((file) => SOURCE_FILE.test(file) && !NOT_CHECKED.test(file))
    .flatMap((file) =>
      findHardcodedCopy(readFileSync(join(SRC, file), 'utf8')).map(
        ({ line, text }) => `${file}:${line} ${text}`,
      ),
    );
}

describe('migrated paths hold no hard-coded copy', () => {
  for (const migrated of MIGRATED) {
    test(migrated, () => {
      expect(offendersIn(join(SRC, migrated))).toEqual([]);
    });
  }
});

describe('the whole source tree', () => {
  test('is covered by the migrated paths', () => {
    expect(MIGRATED).toEqual(['App.tsx', 'components/', 'lib/']);
  });

  test('holds no hard-coded copy in any component file', () => {
    const offenders = sourceFiles(SRC)
      .map((file) => relative(SRC, file))
      .filter((file) => /\.tsx$/.test(file) && !NOT_CHECKED.test(file))
      .flatMap((file) =>
        findHardcodedCopy(readFileSync(join(SRC, file), 'utf8')).map(
          ({ line, text }) => `${file}:${line} ${text}`,
        ),
      );
    expect(offenders).toEqual([]);
  });
});
