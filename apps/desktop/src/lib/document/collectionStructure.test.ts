import { describe, expect, test } from 'bun:test';
import type { CollectionSchema, CollectionValidator } from '@db/shared';
import { createFormatters } from '@db/i18n';
import { translatorFor } from '../../i18n';
import { type StagedSchemaChange } from '../schemaQueue';
import {
  applyDocumentSchemaChanges,
  collectionIndexChangeKey,
  collectionStats,
  createIndexPreview,
  documentSchemaOpPreview,
  indexDroppable,
  parseValidatorEdit,
  sampledFieldRows,
  stagedIndexDrop,
  stagedValidatorChange,
  validatorEditState,
  withoutCollectionSchemaOps,
} from './collectionStructure';

const users: CollectionSchema = {
  id: 'shop.users',
  database: 'shop',
  name: 'users',
  kind: 'collection',
  capped: false,
  indexes: [],
};

const simple: CollectionValidator = {
  kind: 'jsonSchema',
  schema: '{ "bsonType": "object", "required": ["email"], "properties": { "email": { "bsonType": "string" } } }',
  level: 'moderate',
  action: 'warn',
};

describe('stagedIndexDrop', () => {
  test('index drop staged not executed', () => {
    const change = stagedIndexDrop(users, 'email_1');
    expect(change).toMatchObject({
      key: collectionIndexChangeKey(users, 'email_1'),
      objectKind: 'index',
      action: 'drop',
      schema: 'shop',
      name: 'email_1',
      parent: 'shop.users',
      sql: 'db.users.dropIndex("email_1")',
      transactional: false,
      warnings: [],
      document: { kind: 'dropIndex', ns: { database: 'shop', collection: 'users' }, name: 'email_1' },
    });
  });

  test('keys indexes of same-named collections in different databases apart', () => {
    const other = { ...users, id: 'crm.users', database: 'crm' };
    expect(stagedIndexDrop(users, 'email_1').key).not.toBe(stagedIndexDrop(other, 'email_1').key);
  });

  test('uses getCollection for names the shell cannot dot into', () => {
    const odd = { ...users, id: 'shop.my-users', name: 'my-users' };
    expect(stagedIndexDrop(odd, 'a_1').sql).toBe('db.getCollection("my-users").dropIndex("a_1")');
  });
});

describe('stagedValidatorChange', () => {
  test('validator change staged with collMod preview', () => {
    const change = stagedValidatorChange(users, simple);
    expect(change).toMatchObject({
      key: 'validator:shop.users',
      objectKind: 'table',
      action: 'alter',
      schema: 'shop',
      name: 'users',
      transactional: false,
      document: { kind: 'setValidator', ns: { database: 'shop', collection: 'users' }, validator: simple },
    });
    expect(change.title).toBe('Edit validation rules on users');
    expect(change.sql).toBe(
      [
        'db.runCommand({',
        '  collMod: "users",',
        `  validator: { $jsonSchema: ${simple.schema} },`,
        '  validationLevel: "moderate",',
        '  validationAction: "warn"',
        '})',
      ].join('\n'),
    );
  });

  test('a query validator is the whole validator document and keeps its kind', () => {
    const query: CollectionValidator = { kind: 'query', schema: '{ "age": { "$gte": 0 } }', level: 'strict', action: 'error' };
    const change = stagedValidatorChange(users, query);
    expect(change.sql).toContain('  validator: { "age": { "$gte": 0 } },');
    expect(change.document).toEqual({ kind: 'setValidator', ns: { database: 'shop', collection: 'users' }, validator: query });
  });

  test('removing the rules turns validation off', () => {
    const change = stagedValidatorChange(users, null);
    expect(change.title).toBe('Remove validation rules from users');
    expect(change.action).toBe('drop');
    expect(change.sql).toBe('db.runCommand({ collMod: "users", validator: {}, validationLevel: "off" })');
  });
});

describe('documentSchemaOpPreview', () => {
  test('matches the staged text', () => {
    const change = stagedIndexDrop(users, 'email_1');
    expect(documentSchemaOpPreview(change.document!)).toBe(change.sql);
  });
});

describe('indexDroppable', () => {
  test('_id_ cannot be dropped', () => {
    expect(indexDroppable({ name: '_id_' })).toBe(false);
    expect(indexDroppable({ name: 'email_1' })).toBe(true);
  });
});

describe('validatorEditState', () => {
  test('a simple validator opens in the field grid', () => {
    expect(validatorEditState(simple)).toEqual({
      mode: 'fields',
      fields: [{ name: 'email', bsonType: 'string', required: true }],
      reject: false,
    });
  });

  test('no validator opens an empty field grid', () => {
    expect(validatorEditState(null)).toEqual({ mode: 'fields', fields: [], reject: false });
    expect(validatorEditState(undefined)).toEqual({ mode: 'fields', fields: [], reject: false });
  });

  test('anything else opens as JSON text', () => {
    const strict = { ...simple, level: 'strict' as const };
    expect(validatorEditState(strict)).toEqual({ mode: 'json', validator: strict });
  });
});

describe('parseValidatorEdit', () => {
  test('keeps kind, level and action and stages the edited text', () => {
    const query: CollectionValidator = { kind: 'query', schema: '{}', level: 'strict', action: 'error' };
    expect(parseValidatorEdit(query, '  { age: { $gte: 0 } }  ')).toEqual({
      validator: { ...query, schema: '{ age: { $gte: 0 } }' },
    });
  });

  test('refuses text that is not a document', () => {
    expect(parseValidatorEdit(simple, '')).toEqual({ error: 'Enter the validator as a document, such as { "bsonType": "object" }.' });
    expect(parseValidatorEdit(simple, '[1]').error).toBeDefined();
  });
});

describe('sampledFieldRows', () => {
  test('type share of the documents with the field, presence of all sampled', () => {
    const rows = sampledFieldRows({
      sampled: 4,
      fields: [
        { path: 'age', types: [['int', 3], ['string', 1]], presentIn: 4 },
        { path: 'nick', types: [['string', 1]], presentIn: 1 },
      ],
    });
    expect(rows).toEqual([
      { path: 'age', types: [{ alias: 'int', label: 'Int32', share: 75 }, { alias: 'string', label: 'String', share: 25 }], presence: 100 },
      { path: 'nick', types: [{ alias: 'string', label: 'String', share: 100 }], presence: 25 },
    ]);
  });

  test('an empty sample has no rows', () => {
    expect(sampledFieldRows({ sampled: 0, fields: [] })).toEqual([]);
  });
});

describe('applyDocumentSchemaChanges', () => {
  const drop = stagedIndexDrop(users, 'a_1');
  const rules = stagedValidatorChange(users, simple);
  const sqlChange = { ...drop, key: 'sql', document: undefined } as StagedSchemaChange;

  test('runs each op in order and reports what applied', async () => {
    const ran: string[] = [];
    const result = await applyDocumentSchemaChanges([drop, sqlChange, rules], async (op) => {
      ran.push(op.kind);
    }, () => true);
    expect(ran).toEqual(['dropIndex', 'setValidator']);
    expect(result).toEqual({ applied: [drop, rules], failure: null, unsent: 0 });
  });

  test('sends nothing more once the connection may have moved', async () => {
    const ran: string[] = [];
    const result = await applyDocumentSchemaChanges([drop, sqlChange, rules], async (op) => {
      ran.push(op.kind);
    }, () => ran.length === 0);
    expect(ran).toEqual(['dropIndex']);
    expect(result).toEqual({ applied: [drop], failure: null, unsent: 1 });
  });

  test('stops at the first failure and keeps the rest staged', async () => {
    const ran: string[] = [];
    const result = await applyDocumentSchemaChanges([drop, rules], async (op) => {
      ran.push(op.kind);
      throw new Error('index not found with name [a_1]');
    }, () => true);
    expect(ran).toEqual(['dropIndex']);
    expect(result.applied).toEqual([]);
    expect(result.failure).toBe(`${drop.title}: index not found with name [a_1]`);
  });
});

describe('createIndexPreview', () => {
  const ns = { database: 'shop', collection: 'users' };
  const draft = { name: null, keys: [['email', '1']] as [string, string][], unique: false, sparse: false, hidden: false, ttlSeconds: null, partialFilter: '' };

  test('keys only', () => {
    expect(createIndexPreview(ns, draft)).toBe('db.users.createIndex({ email: 1 })');
  });

  test('with every option set', () => {
    expect(
      createIndexPreview(ns, {
        ...draft,
        name: 'by_email',
        keys: [['email', '1'], ['bio', 'text']],
        unique: true,
        sparse: true,
        hidden: true,
        ttlSeconds: 60,
        partialFilter: ' { active: true } ',
      }),
    ).toBe(
      'db.users.createIndex({ email: 1, bio: "text" }, { name: "by_email", unique: true, sparse: true, hidden: true, expireAfterSeconds: 60, partialFilterExpression: { active: true } })',
    );
  });
});

describe('collectionIndexChangeKey', () => {
  test('dots in collection and index names cannot make two indexes share a key', () => {
    const nested: CollectionSchema = { ...users, id: 'shop.users.address', name: 'users.address' };
    expect(collectionIndexChangeKey(users, 'address.city_1')).not.toBe(collectionIndexChangeKey(nested, 'city_1'));
    expect(stagedIndexDrop(users, 'address.city_1').key).not.toBe(stagedIndexDrop(nested, 'city_1').key);
  });
});

describe('withoutCollectionSchemaOps', () => {
  const orders: CollectionSchema = { ...users, id: 'shop.orders', name: 'orders' };
  const on = (change: StagedSchemaChange, connectionId: string): StagedSchemaChange => ({ ...change, connectionId });

  test('drops the staged index and validator changes of a dropped collection only', () => {
    const queue = [
      on(stagedIndexDrop(users, 'email_1'), 'c1'),
      on(stagedValidatorChange(users, null), 'c1'),
      on(stagedIndexDrop(orders, 'total_1'), 'c1'),
      on(stagedIndexDrop(users, 'email_1'), 'c2'),
      on({ ...stagedIndexDrop(users, 'x'), document: undefined }, 'c1'),
    ];
    const kept = withoutCollectionSchemaOps(queue, 'c1', [{ database: 'shop', collection: 'users' }]);
    expect(kept).toEqual([queue[2], queue[3], queue[4]]);
  });
});

describe('collection structure copy localized', () => {
  const pt = translatorFor('pt-BR').t;
  const es = translatorFor('es').t;

  test('staged titles', () => {
    expect(stagedIndexDrop(users, 'email_1', pt).title).toBe('Excluir índice email_1');
    expect(stagedValidatorChange(users, simple, es).title).toBe('Editar reglas de validación en users');
    expect(stagedValidatorChange(users, null, pt).title).toBe('Remover regras de validação de users');
  });

  test('shell previews stay identical in every locale', () => {
    expect(stagedIndexDrop(users, 'email_1', pt).sql).toBe('db.users.dropIndex("email_1")');
    expect(stagedIndexDrop(users, 'email_1', es).sql).toBe('db.users.dropIndex("email_1")');
  });

  test('the validator parse error', () => {
    expect(parseValidatorEdit(simple, '', es)).toEqual({
      error: 'Ingresa el validador como un documento, como { "bsonType": "object" }.',
    });
  });

  test('an apply failure keeps the change title and the server text', async () => {
    const drop = stagedIndexDrop(users, 'a_1', pt);
    const { failure } = await applyDocumentSchemaChanges(
      [drop],
      async () => {
        throw new Error('');
      },
      () => true,
      pt,
    );
    expect(failure).toBe('Excluir índice a_1: Não foi possível aplicar a alteração');
  });
});

describe('collectionStats', () => {
  const stats = (t: ReturnType<typeof translatorFor>['t'], patch: Partial<CollectionSchema> = {}) =>
    collectionStats({ ...users, documentCount: 1234, sizeMb: 1.54, ...patch }, t, createFormatters(t === pt ? 'pt-BR' : 'en'));
  const pt = translatorFor('pt-BR').t;
  const en = translatorFor('en').t;

  test('document counts use the locale grouping', () => {
    expect(stats(en)).toEqual(['shop database', '1,234 documents', '1.5 MB']);
    expect(stats(pt)).toEqual(['banco de dados shop', '1.234 documentos', '1.5 MB']);
  });

  test('a single document reads in the singular where the language has one', () => {
    expect(stats(pt, { documentCount: 1 })[1]).toBe('1 documento');
    expect(stats(en, { documentCount: 1 })[1]).toBe('1 documents');
  });

  test('unknown count and size are left out, and a view says it is read-only', () => {
    expect(stats(en, { documentCount: null, sizeMb: null })).toEqual(['shop database']);
    expect(stats(pt, { kind: 'view', documentCount: null, sizeMb: null })).toEqual(['View somente leitura']);
  });
});

describe('collectionStats of zero documents', () => {
  test('pt-BR says Nenhum documento, es keeps 0 documentos', () => {
    const empty = { ...users, documentCount: 0, sizeMb: null };
    expect(collectionStats(empty, translatorFor('pt-BR').t)[1]).toBe('Nenhum documento');
    expect(collectionStats(empty, translatorFor('es').t)[1]).toBe('0 documentos');
  });
});
