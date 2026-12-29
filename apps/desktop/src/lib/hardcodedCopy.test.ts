import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { findHardcodedCopy } from '@db/i18n/testing';

const SRC = join(import.meta.dir, '..');

const SOURCE_FILE = /\.tsx?$/;
// Catalogs hold the copy itself; the changelog data is generated.
const NOT_CHECKED = /\.test\.tsx?$|^lib\/changelog\.data\.ts$|^locales\//;

function sourceFiles(path: string): string[] {
  if (statSync(path).isFile()) return [path];
  return readdirSync(path).flatMap((name) => sourceFiles(join(path, name)));
}

test('the source tree holds no hard-coded copy', () => {
  const offenders = sourceFiles(SRC)
    .map((file) => relative(SRC, file).replaceAll('\\', '/'))
    .filter((file) => SOURCE_FILE.test(file) && !NOT_CHECKED.test(file))
    .flatMap((file) =>
      findHardcodedCopy(readFileSync(join(SRC, file), 'utf8')).map(({ line, text }) => `${file}:${line} ${text}`)
    );
  expect(offenders).toEqual([]);
});
