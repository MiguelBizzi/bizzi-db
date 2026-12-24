import { describe, expect, test } from 'bun:test';
import type { Locale } from './locales';
import { catalogIssues, glossaryIssues } from './testing';

function catalogs<M>(en: M, ptBR: unknown, es: unknown = ptBR) {
  return { en, 'pt-BR': ptBR, es } as unknown as Record<Locale, never>;
}

function issuesFor(set: Record<Locale, never>, locale: Locale, opts?: { allowIdentical?: readonly string[] }) {
  return catalogIssues(set, opts).filter((issue) => issue.locale === locale);
}

describe('catalogIssues', () => {
  test('flags a key missing from a locale', () => {
    const issues = issuesFor(catalogs({ a: 'One', b: 'Two' }, { a: 'Um' }), 'pt-BR');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ key: 'b', kind: 'missing' });
  });

  test('flags a key the English catalog does not have', () => {
    const issues = issuesFor(catalogs({ a: 'One' }, { a: 'Um', z: 'Zed' }), 'pt-BR');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ key: 'z', kind: 'extra' });
  });

  test('reports nested keys with their dotted path', () => {
    const issues = issuesFor(catalogs({ group: { a: 'One' } }, { group: {} }), 'pt-BR');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ key: 'group.a', kind: 'missing' });
  });

  test('flags a renamed placeholder', () => {
    const issues = issuesFor(catalogs({ rows: '{count} rows' }, { rows: '{n} linhas' }), 'pt-BR');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ key: 'rows', kind: 'placeholders' });
  });

  test('flags a dropped rich tag', () => {
    const issues = issuesFor(catalogs({ apply: 'Apply <b>now</b>' }, { apply: 'Aplicar agora' }), 'pt-BR');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ key: 'apply', kind: 'placeholders' });
  });

  test('flags plural forms without one or other', () => {
    const en = { rows: { one: '{count} row', other: '{count} rows' } };
    const issues = issuesFor(catalogs(en, { rows: { zero: 'Nenhuma linha', other: '{count} linhas' } }), 'pt-BR');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ key: 'rows', kind: 'plural' });
  });

  test('flags a string where English has plural forms', () => {
    const en = { rows: { one: '{count} row', other: '{count} rows' } };
    const issues = issuesFor(catalogs(en, { rows: '{count} linhas' }), 'pt-BR');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ key: 'rows', kind: 'plural' });
  });

  test('flags a leaf left identical to English', () => {
    const issues = issuesFor(catalogs({ save: 'Save' }, { save: 'Save' }), 'pt-BR');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ key: 'save', kind: 'untranslated' });
  });

  test('allows identical leaves that are only never-translate tokens', () => {
    const set = catalogs({ engine: 'PostgreSQL', both: 'MySQL 8 / {count}', code: 'NULL' }, {
      engine: 'PostgreSQL',
      both: 'MySQL 8 / {count}',
      code: 'NULL',
    });
    expect(issuesFor(set, 'pt-BR')).toEqual([]);
  });

  test('allows identical leaves listed in allowIdentical', () => {
    const set = catalogs({ term: 'Schema' }, { term: 'Schema' });
    expect(issuesFor(set, 'pt-BR', { allowIdentical: ['term'] })).toEqual([]);
  });

  test('flags a forbidden term', () => {
    const issues = issuesFor(catalogs({ del: 'Delete row' }, { del: 'Deletar linha' }), 'pt-BR');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ key: 'del', kind: 'forbidden' });
  });

  test('matches a forbidden term at the start of a word, so inflections are caught', () => {
    const issues = issuesFor(catalogs({ a: 'Computers' }, { a: 'Computadores' }, { a: 'Ordenadores' }), 'es');
    expect(issues.map((issue) => issue.kind)).toEqual(['forbidden']);
  });

  test('does not match a forbidden term inside another word', () => {
    const set = catalogs({ a: 'Coordinator' }, { a: 'Coordenador' }, { a: 'Coordinador' });
    expect(catalogIssues(set)).toEqual([]);
  });

  test('catches inflections of deletar', () => {
    const issues = issuesFor(catalogs({ a: 'Row deleted' }, { a: 'Registro deletado' }), 'pt-BR');
    expect(issues.map((issue) => issue.kind)).toEqual(['forbidden']);
  });

  test('ignores a code identifier that happens to contain a forbidden stem', () => {
    const set = catalogs({ a: 'e.g. deleted_at IS NULL' }, { a: 'ex.: deleted_at IS NULL' });
    expect(catalogIssues(set)).toEqual([]);
  });

  test('ignores the SQL keyword DELETE written in capitals', () => {
    const set = catalogs({ a: 'DELETE without WHERE' }, { a: 'DELETE sem WHERE' }, { a: 'DELETE sin WHERE' });
    expect(catalogIssues(set)).toEqual([]);
  });

  test('still flags deletar next to the DELETE keyword, in any case', () => {
    for (const text of ['Deletar linha', 'DELETAR LINHA', 'DELETE vai DELETAR tudo']) {
      const issues = issuesFor(catalogs({ a: 'Remove' }, { a: text }, { a: 'Eliminar' }), 'pt-BR');
      expect(issues.map((issue) => issue.kind)).toEqual(['forbidden']);
    }
  });

  test('applies each locale its own forbidden list', () => {
    const issues = issuesFor(catalogs({ a: 'Computer' }, { a: 'Computador' }, { a: 'Ordenador' }), 'es');
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ locale: 'es', kind: 'forbidden' });
  });
});

describe('glossaryIssues', () => {
  test('flags a leaf that drops the glossary term', () => {
    const set = catalogs({ open: 'Open Pending Changes' }, { open: 'Abrir mudanças' }, { open: 'Abrir cambios pendientes' });
    const issues = glossaryIssues([set]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ locale: 'pt-BR', key: 'open', kind: 'glossary' });
  });

  test('ignores case and accents when matching the locale term', () => {
    const set = catalogs({ open: 'Open the SSH tunnel' }, { open: 'Abrir o TUNEL ssh' }, { open: 'Abrir el túnel SSH' });
    expect(glossaryIssues([set])).toEqual([]);
  });

  test('accepts plural forms of the locale term', () => {
    const set = catalogs({ list: 'Saved connections' }, { list: 'Conexões salvas' }, { list: 'Conexiones guardadas' });
    expect(glossaryIssues([set])).toEqual([]);
  });

  test('accepts the macOS keychain wording in pt-BR', () => {
    const set = catalogs({ k: 'Use the keychain' }, { k: 'Use o Acesso às Chaves' }, { k: 'Usa el llavero' });
    expect(glossaryIssues([set])).toEqual([]);
  });

  test('only enforces entries marked enforce', () => {
    const set = catalogs({ a: 'Open the table' }, { a: 'Abrir a coisa' }, { a: 'Abrir la cosa' });
    expect(glossaryIssues([set])).toEqual([]);
  });

  test('checks every catalog set passed in', () => {
    const good = catalogs({ a: 'Connection' }, { a: 'Conexão' }, { a: 'Conexión' });
    const bad = catalogs({ b: 'New connection' }, { b: 'Nova ligação' }, { b: 'Nueva conexión' });
    const issues = glossaryIssues([good, bad]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ locale: 'pt-BR', key: 'b', kind: 'glossary' });
  });
});
