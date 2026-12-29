import { describe, expect, test } from 'bun:test';
import { renderToString } from 'react-dom/server';
import type { ImportParseResult, ImportRow } from '@db/shared';
import type { ComponentProps } from 'react';
import { I18nProvider, tEn } from '../../i18n';
import type { ColumnDefinition } from '../../types';
import { createImportSession, type ImportSession } from '../../lib/import/importSession';
import type { ImportTarget } from '../../lib/import/importTarget';
import { ImportPanel } from './ImportDialog';
import { waitUntil } from '../../lib/waitUntil.testing';

const tableTarget = (columns: ColumnDefinition[]): ImportTarget => ({
  kind: 'table',
  table: {
    id: 'public.people',
    schema: 'public',
    name: 'people',
    rowCount: 0,
    sizeMb: 0,
    tags: [],
    columns,
    indexes: [],
    createdAt: '',
    updatedAt: '',
  },
});
const PEOPLE = tableTarget([
  { name: 'id', type: 'integer', isNullable: false },
  { name: 'name', type: 'text' },
  { name: 'email', type: 'text', isNullable: false },
]);
const USERS: ImportTarget = {
  kind: 'collection',
  collection: { id: 'shop.users', database: 'shop', name: 'users', kind: 'collection', capped: false, indexes: [] },
};

const csv = (columns: string[], rowCount: number, replacedCharacters = false): ImportParseResult => ({
  summary: { format: 'csv', encoding: 'utf-8', delimiter: ',', columns, rowCount, replacedCharacters },
});
const row = (line: number, cells: ImportRow['cells'], extra: Partial<ImportRow> = {}): ImportRow => ({
  line,
  cells,
  extraCells: false,
  ...extra,
});

async function open(target: ImportTarget, parsed: ImportParseResult, rows: ImportRow[] = []) {
  const session = createImportSession(
    { file: { id: 'f', name: 'people.csv', sizeBytes: 1 }, target, dialect: target.kind === 'table' ? 'PostgreSQL' : 'MongoDB' },
    {
      pick: async () => null,
      parse: async () => parsed,
      rows: async (_, offset, limit) => rows.slice(offset, offset + limit),
      check: async (documents) => documents.map(() => null),
      release: async () => {},
      knownFields: async () => [],
      later: () => () => {},
    },
    () => tEn,
  );
  session.start();
  await waitUntil(() => {
    const { phase, scan, scanError } = session.state();
    return phase === 'failed' || scan !== null || scanError !== null;
  });
  return session;
}

function render(session: ImportSession, target: ImportTarget, props: Partial<ComponentProps<typeof ImportPanel>> = {}) {
  return renderToString(
    <I18nProvider locale="en">
      <ImportPanel
        session={session}
        target={target}
        environment="development"
        blocked={null}
        onStage={() => true}
        onClose={() => {}}
        {...props}
      />
    </I18nProvider>,
  );
}

const reviewButton = (html: string) => html.match(/<button[^>]*>(?=<span aria-live)/)?.[0] ?? '';

describe('the import dialog', () => {
  test('reads the file first', () => {
    const session = createImportSession(
      { file: { id: 'f', name: 'people.csv', sizeBytes: 1 }, target: PEOPLE, dialect: 'PostgreSQL' },
      {} as never,
      () => tEn,
    );
    const html = render(session, PEOPLE);
    expect(html).toContain('Import into public.people');
    expect(html).toContain('people.csv');
    expect(html).toContain('Reading the file…');
    expect(reviewButton(html)).toContain('disabled');
  });

  test('shows the mapping, the preview, and columns that get no value', async () => {
    const session = await open(PEOPLE, csv(['id', 'name'], 1), [row(2, ['1', ''])]);
    const html = render(session, PEOPLE);
    expect(html).toContain('First row is the header');
    expect(html).toContain('This column needs a value and gets none from the file: email.');
    expect(html).toContain('<span class="text-muted-foreground italic">NULL</span>');
    expect(html).toContain('Review 1 row');
    expect(reviewButton(html)).not.toContain('disabled=""');
  });

  test('rows with errors hold the review until they are skipped', async () => {
    const session = await open(PEOPLE, csv(['id', 'name'], 2), [row(2, ['x', 'Ada']), row(3, ['2', 'Bo'])]);
    let html = render(session, PEOPLE);
    expect(html).toContain('Not a whole number');
    expect(html).toContain('Skip 1 row with errors');
    expect(html).toContain('1 of 2 rows has errors.');
    expect(reviewButton(html)).toContain('disabled=""');
    session.setSkipErrors(true);
    html = render(session, PEOPLE);
    expect(reviewButton(html)).not.toContain('disabled=""');
    expect(html).toContain('Review 1 row');
  });

  test('counts the errors it does not list', async () => {
    const rows = Array.from({ length: 1200 }, (_, i) => row(i + 2, ['x', '']));
    const html = render(await open(PEOPLE, csv(['id', 'name'], 1200), rows), PEOPLE);
    expect(html).toContain('Showing the first 200 of 1,200');
  });

  test('a refused file shows why and keeps the options that may fix it', async () => {
    const html = render(await open(PEOPLE, { error: { code: 'unclosedQuote', line: 4 } }), PEOPLE);
    expect(html).toContain('A quote opened on line 4 is never closed.');
    expect(html).toContain('Encoding');
    const tooLarge = render(await open(PEOPLE, { error: { code: 'tooLarge' } }), PEOPLE);
    expect(tooLarge).toContain('larger than 50 MB');
    expect(tooLarge).not.toContain('Encoding');
  });

  test('warns about unreadable characters, production and a staged drop', async () => {
    const session = await open(PEOPLE, csv(['id'], 1, true), [row(2, ['1'])]);
    const html = render(session, PEOPLE, { environment: 'production', blocked: 'A drop is staged' });
    expect(html).toContain('Some characters could not be read. Try another encoding.');
    expect(html).toContain('Nothing is written until you approve it in Pending Changes.');
    expect(html).toContain('A drop is staged');
    expect(reviewButton(html)).toContain('disabled=""');
  });

  test('a CSV file into a collection maps to fields', async () => {
    const html = render(await open(USERS, csv(['name'], 1), [row(2, ['Ada'])]), USERS);
    expect(html).toContain('aria-label="Field for name"');
    expect(html).toContain('aria-label="Type for name"');
    expect(html).not.toContain('Treat empty cells as NULL');
  });

  test('a JSON file into a collection has nothing to map', async () => {
    const session = await open(
      USERS,
      { summary: { format: 'json', encoding: 'utf-8', delimiter: null, columns: ['a'], rowCount: 1, replacedCharacters: false } },
      [row(1, [{ number: '1' }], { raw: '{"a":1}' })],
    );
    const html = render(session, USERS);
    expect(html).not.toContain('File column');
    expect(html).not.toContain('Delimiter');
    expect(html).toContain('Review 1 row');
  });

  test('a wide file mounts only the columns near the viewport', async () => {
    const names = Array.from({ length: 1000 }, (_, i) => `c${i}`);
    const target = tableTarget(names.map((name) => ({ name, type: 'text' })));
    const html = render(await open(target, csv(names, 1), [row(2, names)]), target);
    expect(html).toContain('Table column for c0"');
    expect(html).not.toContain('Table column for c100"');
    expect(html.match(/<td/g)!.length).toBeLessThan(40);
  });

  test('file values are never markup', async () => {
    const html = render(await open(PEOPLE, csv(['name'], 1), [row(2, ['<img src=x>'])]), PEOPLE);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x&gt;');
  });

  test('records on one line are numbered, and only the bad one is marked', async () => {
    const parsed: ImportParseResult = {
      summary: { format: 'json', encoding: 'utf-8', delimiter: null, columns: ['id'], rowCount: 3, replacedCharacters: false },
    };
    const rows = ['1', 'x', '3'].map((id) => row(1, [id], { raw: `{"id":"${id}"}` }));
    const html = render(await open(PEOPLE, parsed, rows), PEOPLE);
    expect(html.match(/bg-rose-500\/15/g)).toHaveLength(1);
    expect(html.match(/<th[^>]*scope="col"[^>]*>Record</g)).toHaveLength(2);
    expect(html).not.toMatch(/>Line</);
    expect(html).toContain('text-muted-foreground">2</td>');
  });

  test('a repeated column is explained on its pickers', async () => {
    const session = await open(PEOPLE, csv(['id', 'name'], 1), [row(2, ['1', 'Ada'])]);
    session.setMapping(1, 'id');
    const html = render(session, PEOPLE);
    expect(html.match(/title="Another file column goes into the same column"/g)).toHaveLength(2);
    expect(html.match(/aria-describedby=/g)).toHaveLength(2);
  });

  test('a long key is cut in the headers', async () => {
    const key = 'k'.repeat(5000);
    const parsed = csv(['a'], 1);
    const html = render(await open(USERS, { summary: { ...parsed.summary!, format: 'json', columns: [key] } }, [
      row(1, ['x'], { raw: '{}' }),
    ]), USERS);
    expect(html).not.toContain('k'.repeat(300));
  });
});
