import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = join(import.meta.dir, '..');

function files(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      if (entry === 'ddl') continue;
      found.push(...files(path));
    } else if (/\.(ts|tsx)$/.test(entry) && !entry.endsWith('.test.ts') && !entry.endsWith('.test.tsx')) {
      found.push(path);
    }
  }
  return found;
}

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
}

const ENGINE = `['"](?:PostgreSQL|MySQL|SQLServer|Supabase|MongoDB)['"]`;
const ENGINE_COMPARE = new RegExp(
  `(?:===|!==)\\s*${ENGINE}|${ENGINE}\\s*(?:===|!==)|\\bcase\\s+${ENGINE}|\\.(?:includes|has)\\(\\s*${ENGINE}`,
);

/** Engines may be keys of a table looked up by family; a platform's own facts belong in its metadata. */
const PLATFORM_KEY = /^\s*['"]?Supabase['"]?\s*:/m;
const PLATFORM_KEY_ALLOWED = ['components/icons/EngineLogo.tsx'];

describe('dialect boundary', () => {
  test('shared UI does not import the PostgreSQL module', () => {
    const offenders: string[] = [];
    for (const path of files(root)) {
      const text = readFileSync(path, 'utf8');
      if (
        text.includes('DIALECTS.PostgreSQL') ||
        text.includes('ddl/postgres') ||
        text.includes("objectDdlFor('PostgreSQL')") ||
        text.includes('objectDdlFor("PostgreSQL")')
      ) {
        offenders.push(relative(root, path));
      }
    }
    expect(offenders).toEqual([]);
  });

  test('shared code does not default to PostgreSQL or branch on an engine name', () => {
    const offenders: string[] = [];
    for (const path of files(root)) {
      const text = readFileSync(path, 'utf8');
      if (/=\s*['"]PostgreSQL['"]/.test(text) || ENGINE_COMPARE.test(text)) {
        offenders.push(relative(root, path));
      }
    }
    expect(offenders).toEqual([]);
  });

  test('shared code does not look up a platform by name', () => {
    const offenders = files(root)
      .filter((path) => PLATFORM_KEY.test(stripComments(readFileSync(path, 'utf8'))))
      .map((path) => relative(root, path).replaceAll('\\', '/'));
    expect(offenders).toEqual(PLATFORM_KEY_ALLOWED);
  });

  test.each([
    "if (dialect === 'Supabase') {",
    "switch (dialect) { case 'Supabase': return 1; }",
    "['Supabase', 'Neon'].includes(dialect) || names.includes('Supabase')",
    'platforms.has("Supabase")',
  ])('notices the engine branch in %s', (code) => {
    expect(ENGINE_COMPARE.test(code)).toBe(true);
  });

  test('notices a platform key and leaves text alone', () => {
    expect(PLATFORM_KEY.test("const HINTS = {\n  Supabase: 'x',\n};")).toBe(true);
    const text = "hint: 'Open Supabase: buckets', supabase: { mode: 'case Supabase' }";
    expect(PLATFORM_KEY.test(text) || ENGINE_COMPARE.test(text)).toBe(false);
  });

  test('shared code does not emit engine SQL literals', () => {
    const offenders: string[] = [];
    for (const path of files(root)) {
      const code = stripComments(readFileSync(path, 'utf8'));
      const rel = relative(root, path);
      if (code.includes('BEGIN;') || code.includes('COMMIT;')) offenders.push(rel);
      if (!rel.endsWith('sqlContext.ts') && /\bLIMIT\s/.test(code)) offenders.push(rel);
    }
    expect(offenders).toEqual([]);
  });
});
