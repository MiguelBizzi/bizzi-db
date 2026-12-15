import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { findHardcodedCopy } from '@db/i18n/testing';

const SRC = join(import.meta.dir, '..');

// Paths under apps/desktop/src whose copy is fully localized. Each extraction task appends its own.
const MIGRATED: string[] = ['App.tsx', 'components/', 'lib/'];

const SOURCE_FILE = /\.tsx?$/;
const NOT_CHECKED = /\.test\.tsx?$|^lib\/changelog\.data\.ts$/;

function sourceFiles(path: string): string[] {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path).flatMap((name) => sourceFiles(join(path, name)));
}

describe('migrated folders hold no hard-coded copy', () => {
  for (const migrated of MIGRATED) {
    test(migrated, () => {
      const offenders = sourceFiles(join(SRC, migrated))
        .map((file) => relative(SRC, file))
        .filter((file) => SOURCE_FILE.test(file) && !NOT_CHECKED.test(file))
        .flatMap((file) =>
          findHardcodedCopy(readFileSync(join(SRC, file), 'utf8')).map(
            ({ line, text }) => `${file}:${line} ${text}`
          )
        );
      expect(offenders).toEqual([]);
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
        findHardcodedCopy(readFileSync(join(SRC, file), 'utf8')).map(({ line, text }) => `${file}:${line} ${text}`)
      );
    expect(offenders).toEqual([]);
  });
});
