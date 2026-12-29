import { describe, expect, test } from 'bun:test';
import type { ImportFileInfo, ImportOptions, ImportParseResult, ImportRow, ImportSummary } from '@db/shared';
import { tEn } from '../../i18n';
import type { ColumnDefinition, TableSchema } from '../../types';
import {
  createFilePicker,
  createImportSession,
  pendingImportOf,
  KNOWN_FIELDS_WAIT_MS,
  RESCAN_DELAY_MS,
  type ImportSessionIo,
} from './importSession';
import type { ImportTarget } from './importTarget';
import { handled, nextTurn, waitUntil } from '../waitUntil.testing';

const COLUMNS: ColumnDefinition[] = [
  { name: 'id', type: 'integer', isNullable: false },
  { name: 'name', type: 'text' },
];
const TABLE: ImportTarget = {
  kind: 'table',
  table: {
    id: 'public.t',
    schema: 'public',
    name: 't',
    rowCount: 0,
    sizeMb: 0,
    tags: [],
    columns: COLUMNS,
    indexes: [],
    createdAt: '',
    updatedAt: '',
  } satisfies TableSchema,
};
const COLLECTION: ImportTarget = {
  kind: 'collection',
  collection: { id: 'shop.users', database: 'shop', name: 'users', kind: 'collection', capped: false, indexes: [] },
};

const FILE: ImportFileInfo = { id: 'f1', name: 't.csv', sizeBytes: 10 };
const summary = (extra: Partial<ImportSummary> = {}): ImportSummary => ({
  format: 'csv',
  encoding: 'utf-8',
  delimiter: ',',
  columns: ['id', 'name'],
  rowCount: 2,
  replacedCharacters: false,
  ...extra,
});
const ROWS: ImportRow[] = [
  { line: 2, cells: ['1', 'Ada'], extraCells: false },
  { line: 3, cells: ['x', ''], extraCells: false },
];

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(error: unknown): void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

type Session = ReturnType<typeof createImportSession>;
const checked = (session: Session) => session.state().scan !== null || session.state().scanError !== null;

interface Parse extends Deferred<ImportParseResult> {
  id: string;
  options: ImportOptions;
}

function setup(target: ImportTarget = TABLE, overrides: Partial<ImportSessionIo> = {}, file = FILE) {
  const parses: Parse[] = [];
  const pages: string[] = [];
  const released: string[] = [];
  const delays: number[] = [];
  let timer: (() => void) | null = null;
  const session = createImportSession(
    { file, target, dialect: target.kind === 'table' ? 'PostgreSQL' : 'MongoDB' },
    {
      pick: async () => null,
      parse: (id, options) => {
        const parse = { ...deferred<ImportParseResult>(), id, options };
        parses.push(parse);
        return parse.promise;
      },
      rows: async (id, offset, limit) => {
        pages.push(`${id}:${offset}:${limit}`);
        return ROWS.slice(offset, offset + limit);
      },
      check: async (documents) => documents.map(() => null),
      release: async (id) => void released.push(id),
      knownFields: async () => [],
      later: (run, ms) => {
        delays.push(ms);
        timer = run;
        return () => {
          if (timer === run) timer = null;
        };
      },
      ...overrides,
    },
    () => tEn,
  );
  const fire = async () => {
    const run = timer;
    timer = null;
    if (!run) return;
    run();
    await waitUntil(() => checked(session));
  };
  return { session, parses, pages, released, delays, fire, hasTimer: () => timer !== null };
}

/** Returns once the rows are checked or the check waits on a timer, unless `until` says otherwise. */
async function opened(
  target?: ImportTarget,
  extra?: Partial<ImportSummary>,
  overrides?: Partial<ImportSessionIo>,
  until?: () => boolean,
) {
  const context = setup(target, overrides);
  context.session.start();
  context.parses[0].resolve({ summary: summary(extra) });
  await waitUntil(until ?? (() => checked(context.session) || context.hasTimer()));
  return context;
}

describe('opening a file', () => {
  test('detects everything, maps the columns and checks the rows', async () => {
    const { session, parses, pages } = setup();
    session.start();
    expect(session.state()).toMatchObject({ phase: 'reading', scan: null });
    expect(parses[0].options).toEqual({ format: null, encoding: null, delimiter: null, hasHeader: true });
    expect(pages).toEqual([]);
    parses[0].resolve({ summary: summary() });
    await waitUntil(() => checked(session));
    expect(session.state()).toMatchObject({
      phase: 'ready',
      mapping: ['id', 'name'],
      emptyAsNull: true,
      firstRows: ROWS,
      scan: { rowCount: 2, errorRows: 1 },
    });
  });

  test('a JSON file starts with empty text kept', async () => {
    const { session } = await opened(TABLE, { format: 'json', delimiter: null });
    expect(session.state().emptyAsNull).toBe(false);
  });

  test('a refused file asks for no rows', async () => {
    const { session, parses, pages } = setup();
    session.start();
    parses[0].resolve({ error: { code: 'unclosedQuote', line: 7 } });
    await handled(parses[0].promise);
    expect(session.state()).toMatchObject({ phase: 'failed', error: { code: 'unclosedQuote', line: 7 } });
    expect(pages).toEqual([]);
  });

  test('options that may fix a refused file stay while it is read again', async () => {
    const { session, parses } = setup();
    session.start();
    expect(session.state().offersOptions).toBe(false);
    parses[0].resolve({ error: { code: 'unclosedQuote', line: 7 } });
    await waitUntil(() => session.state().phase === 'failed');
    expect(session.state().offersOptions).toBe(true);
    session.setOptions({ encoding: 'utf-16le' });
    expect(session.state()).toMatchObject({ phase: 'reading', offersOptions: true });
    const large = setup();
    large.session.start();
    large.parses[0].resolve({ error: { code: 'tooLarge' } });
    await waitUntil(() => large.session.state().phase === 'failed');
    expect(large.session.state().offersOptions).toBe(false);
  });

  test('a call that fails is an error too', async () => {
    const { session, parses } = setup();
    session.start();
    parses[0].reject('The import file is no longer open');
    await waitUntil(() => session.state().phase === 'failed');
    expect(session.state()).toMatchObject({ phase: 'failed', error: { message: 'The import file is no longer open' } });
  });
});

describe('changing how the file is read', () => {
  test('parses again with what was chosen and keeps the rest detected', async () => {
    const { session, parses } = await opened();
    session.setOptions({ encoding: 'windows-1252' });
    expect(parses[1].options).toEqual({ format: null, encoding: 'windows-1252', delimiter: null, hasHeader: true });
    expect(session.state()).toMatchObject({ phase: 'reading', scan: null, summary: { encoding: 'utf-8' } });
    session.setOptions({ delimiter: ';' });
    expect(parses[2].options).toMatchObject({ encoding: 'windows-1252', delimiter: ';' });
  });

  test('an answer to an older parse is dropped, whichever comes last', async () => {
    for (const olderFirst of [true, false]) {
      const { session, parses, pages } = await opened();
      const before = pages.length;
      session.setOptions({ delimiter: ';' });
      session.setOptions({ delimiter: '|' });
      const older = () => parses[1].resolve({ summary: summary({ delimiter: ';', columns: ['old'] }) });
      if (olderFirst) {
        older();
        await handled(parses[1].promise);
        expect(session.state().phase).toBe('reading');
        expect(pages).toHaveLength(before);
      }
      parses[2].resolve({ summary: summary({ delimiter: '|' }) });
      if (!olderFirst) older();
      await waitUntil(() => checked(session));
      expect(session.state()).toMatchObject({ phase: 'ready', summary: { delimiter: '|', columns: ['id', 'name'] } });
    }
  });

  test('first rows that arrive after a new parse began are dropped', async () => {
    const first = deferred<ImportRow[]>();
    const { session, parses } = setup(TABLE, { rows: () => first.promise });
    session.start();
    parses[0].resolve({ summary: summary() });
    await handled(parses[0].promise);
    session.setOptions({ hasHeader: false });
    first.resolve(ROWS);
    await handled(first.promise);
    expect(session.state()).toMatchObject({ phase: 'reading', firstRows: [] });
  });

  test('the running scan stops, and no row is asked for until the parse ends', async () => {
    const { session, pages, hasTimer, fire } = await opened();
    session.setMapping(0, null);
    expect(hasTimer()).toBe(true);
    const before = pages.length;
    session.setOptions({ encoding: 'utf-16le' });
    expect(hasTimer()).toBe(false);
    session.setMapping(0, 'id');
    session.setEmptyAsNull(false);
    expect(hasTimer()).toBe(false);
    await fire();
    await nextTurn();
    expect(pages).toHaveLength(before);
  });

  test('a mapping made by hand survives when the columns stay the same', async () => {
    const { session, parses } = await opened();
    session.setMapping(1, null);
    session.setOptions({ encoding: 'windows-1252' });
    parses[1].resolve({ error: { code: 'empty' } });
    await waitUntil(() => session.state().phase === 'failed');
    session.setOptions({ encoding: 'utf-8' });
    parses[2].resolve({ summary: summary() });
    await waitUntil(() => checked(session));
    expect(session.state().mapping).toEqual(['id', null]);
    session.setEmptyAsNull(false);
    expect(session.state().mapping).toEqual(['id', null]);
  });

  test('other columns are mapped again', async () => {
    const { session, parses } = await opened();
    session.setMapping(1, null);
    session.setOptions({ delimiter: ';' });
    parses[1].resolve({ summary: summary({ columns: ['name', 'id'] }) });
    await waitUntil(() => checked(session));
    expect(session.state().mapping).toEqual(['name', 'id']);
  });
});

describe('checking the rows', () => {
  test('a change of mapping clears the result and checks again after a pause', async () => {
    const { session, delays, fire, pages } = await opened();
    session.setSkipErrors(true);
    const before = pages.length;
    session.setMapping(0, null);
    expect(session.state()).toMatchObject({ scan: null, scanned: 0, skipErrors: false });
    session.setMapping(0, 'id');
    expect(delays.slice(-2)).toEqual([RESCAN_DELAY_MS, RESCAN_DELAY_MS]);
    expect(pages).toHaveLength(before);
    await fire();
    expect(pages).toHaveLength(before + 1);
    expect(session.state().scan).toMatchObject({ errorRows: 1 });
  });

  test('nothing is checked while the mapping has a problem', async () => {
    const { session, hasTimer } = await opened();
    session.setMapping(1, 'id');
    expect(session.problems()).toEqual({ mapping: [{ kind: 'duplicate', column: 'id' }], field: null });
    expect(hasTimer()).toBe(false);
    session.setMapping(1, null);
    session.setMapping(0, null);
    expect(session.problems().mapping).toEqual([{ kind: 'nothingMapped' }]);
    expect(hasTimer()).toBe(false);
  });

  test('a page that arrives late does not bring back an old result', async () => {
    const late: Deferred<ImportRow[]>[] = [];
    let calls = 0;
    const { session, fire } = await opened(TABLE, {}, {
      rows: async (_, offset, limit) => {
        calls += 1;
        if (calls !== 2) return ROWS.slice(offset, offset + limit);
        late.push(deferred());
        return late[0].promise;
      },
    }, () => late.length === 1);
    session.setMapping(0, null);
    late[0].resolve(ROWS);
    await handled(late[0].promise);
    expect(session.state().scan).toBeNull();
    await fire();
    expect(session.state().scan).toMatchObject({ errorRows: 0 });
  });

  test('a failed check shows its reason', async () => {
    let calls = 0;
    const { session } = await opened(TABLE, {}, {
      rows: async () => {
        calls += 1;
        if (calls === 1) return ROWS;
        throw 'The import file is no longer open';
      },
    });
    expect(session.state()).toMatchObject({ phase: 'ready', scan: null, scanError: 'The import file is no longer open' });
  });
});

describe('a collection', () => {
  test('a CSV file gets fields, typed as the collection already holds them', async () => {
    const { session, fire } = await opened(COLLECTION, { columns: ['zip', 'name'] }, {
      knownFields: async () => [{ name: 'zip', type: 'string' }],
    });
    expect(session.state().fields).toEqual([
      { source: 0, path: 'zip', type: 'string', included: true },
      { source: 1, path: 'name', type: 'auto', included: true },
    ]);
    expect(session.target()).toMatchObject({ kind: 'csvDocuments' });
    await fire();
    expect(session.state().scan).toMatchObject({ rowCount: 2, errorRows: 0 });
  });

  test('the check waits for the types the collection holds', async () => {
    const known = deferred<ColumnDefinition[]>();
    const { session, pages, delays, fire, hasTimer } = await opened(COLLECTION, { columns: ['zip', 'name'] }, {
      knownFields: () => known.promise,
    });
    expect(session.state()).toMatchObject({ phase: 'ready', scan: null });
    session.setEmptyAsNull(false);
    expect(pages).toHaveLength(1);
    expect(delays).toEqual([KNOWN_FIELDS_WAIT_MS]);
    known.resolve([{ name: 'zip', type: 'string' }]);
    await waitUntil(() => checked(session));
    expect(session.state().fields[0].type).toBe('string');
    await fire();
    expect(pendingImportOf(session)?.sample[0]).toEqual({ zip: '1', name: 'Ada' });
    expect(hasTimer()).toBe(false);
  });

  test('a sample that changes nothing or fails starts the check at once', async () => {
    for (const answer of [[], null]) {
      const known = deferred<ColumnDefinition[]>();
      const { session, hasTimer } = await opened(COLLECTION, {}, { knownFields: () => known.promise });
      if (answer) known.resolve(answer);
      else known.reject('no');
      await waitUntil(() => checked(session));
      expect(session.state().scan).toMatchObject({ rowCount: 2 });
      expect(hasTimer()).toBe(false);
    }
  });

  test('a JSON file and a closed dialog do not wait', async () => {
    const known = deferred<ColumnDefinition[]>();
    const io = { knownFields: () => known.promise };
    const { session, parses, pages, hasTimer } = await opened(COLLECTION, {}, {
      ...io,
      pick: async () => ({ ...FILE, id: 'f2' }),
      rows: async (_id, offset) => (offset === 0 ? [{ line: 1, cells: [], raw: '{}', extraCells: false }] : []),
    });
    await session.chooseFile('');
    parses[1].resolve({ summary: summary({ format: 'json', columns: [], rowCount: 1 }) });
    await waitUntil(() => checked(session));
    const { scan } = session.state();
    expect(scan).toMatchObject({ rowCount: 1 });
    known.resolve([]);
    await handled(known.promise);
    expect(session.state().scan).toBe(scan);
    expect(pages).toEqual([]);
    expect(hasTimer()).toBe(false);

    const closing = await opened(COLLECTION, {}, { knownFields: () => new Promise(() => {}) });
    closing.session.stop();
    await nextTurn();
    expect(closing.hasTimer()).toBe(false);
  });

  test('a slow sample holds the check back only for a while, and its types restart it', async () => {
    const known = deferred<ColumnDefinition[]>();
    const { session, fire, hasTimer } = await opened(COLLECTION, { columns: ['zip', 'name'] }, {
      knownFields: () => known.promise,
    });
    await fire();
    expect(session.state()).toMatchObject({ phase: 'ready', scan: { rowCount: 2 } });
    expect(session.state().fields[0].type).toBe('auto');
    known.resolve([{ name: 'zip', type: 'string' }]);
    await waitUntil(() => hasTimer());
    expect(session.state()).toMatchObject({ scan: null, fields: [{ type: 'string' }, { type: 'auto' }] });
    expect(pendingImportOf(session)).toBeNull();
    expect(hasTimer()).toBe(true);
    await fire();
    expect(pendingImportOf(session)?.sample[0]).toEqual({ zip: '1', name: 'Ada' });
  });

  test('a late sample leaves fields the user edited, and a check it does not change', async () => {
    const known = deferred<ColumnDefinition[]>();
    const io = { knownFields: () => known.promise };
    const edited = await opened(COLLECTION, {}, io);
    edited.session.setField(1, { path: 'full' });
    const same = await opened(COLLECTION, { columns: ['other'] }, {
      ...io,
      rows: async () => ROWS.map((each) => ({ ...each, cells: ['a'] })),
    });
    await same.fire();
    const { scan } = same.session.state();
    expect(scan).not.toBeNull();
    known.resolve([{ name: 'id', type: 'string' }]);
    await handled(known.promise);
    await waitUntil(() => checked(edited.session));
    expect(edited.session.state().fields.map(({ type }) => type)).toEqual(['auto', 'auto']);
    expect(edited.session.state().scan).toMatchObject({ rowCount: 2 });
    expect(same.session.state().scan).toBe(scan);
  });

  test('a sample that arrives while the file is read again waits for it', async () => {
    const known = deferred<ColumnDefinition[]>();
    const { session, parses, hasTimer } = await opened(COLLECTION, {}, { knownFields: () => known.promise });
    session.setOptions({ delimiter: ';' });
    known.resolve([{ name: 'id', type: 'string' }]);
    await handled(known.promise);
    expect(session.state().phase).toBe('reading');
    expect(hasTimer()).toBe(false);
    parses[1].resolve({ summary: summary({ delimiter: ';' }) });
    await waitUntil(() => checked(session));
    expect(session.state()).toMatchObject({ phase: 'ready', scan: { rowCount: 2 }, fields: [{ type: 'string' }, {}] });
  });

  test('fields are guessed when the collection cannot be sampled', async () => {
    const { session } = await opened(COLLECTION, {}, { knownFields: () => Promise.reject('no') });
    expect(session.state().fields.map(({ type }) => type)).toEqual(['auto', 'auto']);
  });

  test('fields that no document can hold together stop the check', async () => {
    const { session, hasTimer } = await opened(COLLECTION);
    session.setField(1, { path: 'id' });
    expect(session.problems().field).not.toBeNull();
    expect(hasTimer()).toBe(false);
    session.setField(1, { included: false });
    expect(session.problems()).toEqual({ mapping: [], field: null });
    expect(session.target()).toEqual({ kind: 'csvDocuments', fields: [{ source: 0, path: 'id', type: 'auto' }] });
    session.setField(0, { included: false });
    expect(session.problems().mapping).toEqual([{ kind: 'nothingMapped' }]);
  });

  test('a JSON file has nothing to map', async () => {
    const { session } = await opened(COLLECTION, { format: 'json', columns: [] }, {
      rows: async () => [{ line: 1, cells: [], raw: '{}', extraCells: false }, { line: 2, cells: [], raw: '{}', extraCells: false }],
    });
    expect(session.problems()).toEqual({ mapping: [], field: null });
    expect(session.target()).toEqual({ kind: 'jsonDocuments' });
    expect(session.state().scan).toMatchObject({ rowCount: 2 });
  });
});

describe('the file', () => {
  test('is released once when the dialog closes', async () => {
    const { session, released, hasTimer } = await opened();
    session.setMapping(0, null);
    session.stop();
    await nextTurn();
    session.stop();
    await nextTurn();
    expect(released).toEqual(['f1']);
    expect(hasTimer()).toBe(false);
  });

  test('stays open when the dialog only mounts again', async () => {
    const { session, parses, released } = setup();
    session.start();
    session.stop();
    session.start();
    await nextTurn();
    expect(released).toEqual([]);
    expect(parses).toHaveLength(1);
  });

  test('an answer after closing changes nothing', async () => {
    const { session, parses, pages } = setup();
    session.start();
    session.stop();
    await nextTurn();
    parses[0].resolve({ summary: summary() });
    await handled(parses[0].promise);
    expect(pages).toEqual([]);
    expect(session.state().phase).toBe('reading');
  });

  test('another file starts over and releases the old one', async () => {
    const other = { id: 'f2', name: 'u.csv', sizeBytes: 5 };
    const { session, parses, released } = await opened(TABLE, {}, { pick: async () => other });
    session.setOptions({ delimiter: ';' });
    session.setEmptyAsNull(false);
    await session.chooseFile('Choose');
    expect(released).toEqual(['f1']);
    expect(parses.at(-1)).toMatchObject({ id: 'f2', options: { delimiter: null } });
    parses.at(-1)!.resolve({ summary: summary() });
    await waitUntil(() => checked(session));
    expect(session.state()).toMatchObject({ file: other, emptyAsNull: true, mapping: ['id', 'name'] });
    session.stop();
    await nextTurn();
    expect(released).toEqual(['f1', 'f2']);
  });

  test('cancelling the picker keeps the file', async () => {
    const { session, released, parses } = await opened();
    await session.chooseFile('Choose');
    expect(released).toEqual([]);
    expect(parses).toHaveLength(1);
  });

  test('a file picked after the dialog closed is released', async () => {
    const picked = deferred<ImportFileInfo | null>();
    const { session, released } = await opened(TABLE, {}, { pick: () => picked.promise });
    const choosing = session.chooseFile('Choose');
    session.stop();
    await nextTurn();
    picked.resolve({ id: 'f2', name: 'u.csv', sizeBytes: 5 });
    await choosing;
    expect(released).toEqual(['f1', 'f2']);
  });
});

test('one picker is open at a time', async () => {
  const picked = deferred<ImportFileInfo | null>();
  let opens = 0;
  const pick = createFilePicker({
    pick: () => {
      opens += 1;
      return picked.promise;
    },
    release: async () => {},
  });
  const first = pick('Choose', () => true);
  expect(await pick('Choose', () => true)).toBeNull();
  expect(opens).toBe(1);
  picked.resolve(FILE);
  expect(await first).toBe(FILE);
});

describe('pendingImportOf', () => {
  test('holds the valid rows and the columns they fill, in file order', async () => {
    const { session } = await opened(TABLE, { columns: ['name', 'id'] }, {
      rows: async () => [
        { line: 2, cells: ['Ada', '1'], extraCells: false },
        { line: 3, cells: ['Bo', 'x'], extraCells: false },
      ],
    });
    expect(pendingImportOf(session)).toMatchObject({
      fileName: 't.csv',
      rowCount: 1,
      columns: ['name', 'id'],
      sample: [{ name: 'Ada', id: '1' }],
      payload: { kind: 'sql' },
    });
  });

  test('uses field paths for documents and nothing before the check ends', async () => {
    const { session } = await opened(COLLECTION);
    session.setField(1, { included: false });
    expect(pendingImportOf(session)).toBeNull();
    const again = await opened(COLLECTION);
    expect(pendingImportOf(again.session)?.columns).toEqual(['id', 'name']);
  });

  test('a closed dialog stages nothing', async () => {
    const { session } = await opened();
    expect(pendingImportOf(session)).not.toBeNull();
    session.stop();
    await nextTurn();
    expect(pendingImportOf(session)).toBeNull();
  });
});
