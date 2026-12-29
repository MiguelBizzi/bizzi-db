// Proves the rules in changed-areas.sh against what the code really reads, so a new cross-project import cannot
// quietly leave a check out. When this fails, add the file it names to classify() in changed-areas.sh.
// It reads paths written as one string. A path joined from pieces or built with ${} is not seen, so write it whole.
import { expect, test } from 'bun:test';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

const ROOT = join(import.meta.dir, '../..');
const SCRIPT = join(import.meta.dir, 'changed-areas.sh');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');
const glob = (pattern: string) =>
  [...new Bun.Glob(pattern).scanSync({ cwd: ROOT })].filter((path) => !/(^|\/)(node_modules|dist|target|gen)\//.test(path));

const PACKAGES = Object.fromEntries(
  glob('packages/*/package.json').map((path) => [JSON.parse(read(path)).name as string, dirname(path)]),
);
const SOURCES = glob('{apps,packages}/**/*.{ts,tsx,js,mjs,css,html,json}');
const OWN = {
  web: (path: string) => path.startsWith('apps/web/'),
  desktop: (path: string) => path.startsWith('apps/desktop/') || path.startsWith('packages/'),
};
type App = keyof typeof OWN;

function resolveFile(path: string): string | undefined {
  return [path, `${path}.ts`, `${path}.tsx`, `${path}/index.ts`, `${path}/index.tsx`].find((candidate) => {
    const full = join(ROOT, candidate);
    return existsSync(full) && statSync(full).isFile();
  });
}

function target(text: string, from: string): string | undefined {
  const workspace = Object.keys(PACKAGES).find((name) => text === name || text.startsWith(`${name}/`));
  let path: string | undefined;
  if (text.startsWith('.')) path = normalize(join(dirname(from), text));
  else if (workspace) path = `${PACKAGES[workspace]}/src/index.ts`;
  else if (/^(apps|crates|packages|docker|docs|assets)\//.test(text)) path = text;
  return path && !path.startsWith('..') ? resolveFile(path) : undefined;
}

// Every quoted string, not only imports: tests also read files of other projects by path.
function references(path: string): string[] {
  if (!/\.(tsx?|m?js|css|html|json)$/.test(path)) return [];
  const found: string[] = [];
  for (const [, text] of read(path).matchAll(/['"`]([^'"`\n$]+)['"`]/g)) {
    const file = target(text, path);
    if (file) found.push(file);
  }
  return found;
}

function reached(app: App): string[] {
  const seen = new Set(SOURCES.filter(OWN[app]));
  for (const path of seen) for (const next of references(path)) seen.add(next);
  return [...seen].filter((path) => !OWN[app](path)).sort();
}

function runsArea(path: string, area: string): boolean {
  const result = Bun.spawnSync(['bash', SCRIPT], { stdin: Buffer.from(`${path}\n`), stderr: 'ignore' });
  return result.stdout.toString().split('\n').includes(`${area}=true`);
}

const missed = (app: App) => reached(app).filter((path) => !runsArea(path, app));

function crateReferences(): string[] {
  const manifests = glob('crates/*/Cargo.toml').flatMap((path) =>
    [...read(path).matchAll(/path\s*=\s*"([^"]+)"/g)].map(([, to]) => normalize(join(dirname(path), to, 'Cargo.toml'))),
  );
  const included = glob('crates/**/*.rs').flatMap((path) =>
    [...read(path).matchAll(/include_(?:str|bytes)!\(\s*"([^"]+)"/g)].map(([, to]) => normalize(join(dirname(path), to))),
  );
  return [...new Set([...manifests, ...included])];
}

test('the walk finds the known cross-app import', () => {
  expect(reached('web')).toContain('apps/desktop/src/locales/index.ts');
});

test('an import from inside a package counts as reading that package', () => {
  expect(target('@db/shared/src/anything', 'apps/web/src/main.tsx')).toBe('packages/shared/src/index.ts');
});

test('every file the landing page reaches runs the web job', () => {
  expect(missed('web')).toEqual([]);
});

test('every file the desktop frontend reaches runs the desktop jobs', () => {
  expect(missed('desktop')).toEqual([]);
});

test('crates read nothing outside the rust area', () => {
  const references = crateReferences();
  expect(references).toContain('crates/core/tests/fixtures/import_scripts.json');
  expect(references.filter((path) => !runsArea(path, 'rust'))).toEqual([]);
});
