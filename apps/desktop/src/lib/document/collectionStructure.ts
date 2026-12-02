import type { CollectionSchema, CollectionValidator, FieldSample, IndexDraft, Namespace } from '@db/shared';
import { invokeErrorMessage } from '../invokeError';
import {
  validatorChangeKey,
  type DocumentSchemaOp,
  type StagedSchemaChange,
} from '../schemaQueue';
import { bsonAliasLabel } from './docTree';
import { collectionExpr } from './documentPlan';
import { fieldsFromValidator, type ValidatorField } from './validator';

/** MongoDB's mandatory index on `_id`; the server refuses to drop it. */
export const ID_INDEX = '_id_';

export function indexDroppable(index: { name: string }): boolean {
  return index.name !== ID_INDEX;
}

const nsOf = (collection: Pick<CollectionSchema, 'database' | 'name'>): Namespace => ({
  database: collection.database,
  collection: collection.name,
});

/** Shell text for an op, as `collMod`/`dropIndex` would be typed in mongosh. */
export function documentSchemaOpPreview(op: DocumentSchemaOp): string {
  if (op.kind === 'dropIndex') return `${collectionExpr(op.ns)}.dropIndex(${JSON.stringify(op.name)})`;
  const coll = JSON.stringify(op.ns.collection);
  const { validator } = op;
  // Mirrors `set_validator` in crates/mongo: no validator is `{}` with validation off.
  if (!validator) return `db.runCommand({ collMod: ${coll}, validator: {}, validationLevel: "off" })`;
  const body = validator.kind === 'jsonSchema' ? `{ $jsonSchema: ${validator.schema} }` : validator.schema;
  return [
    'db.runCommand({',
    `  collMod: ${coll},`,
    `  validator: ${body},`,
    `  validationLevel: ${JSON.stringify(validator.level)},`,
    `  validationAction: ${JSON.stringify(validator.action)}`,
    '})',
  ].join('\n');
}

const shellKey = (field: string) => (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(field) ? field : JSON.stringify(field));

/** The `createIndex` call a draft runs, for the drawer's preview. */
export function createIndexPreview(ns: Namespace, draft: IndexDraft): string {
  const keys = draft.keys
    .map(([field, kind]) => `${shellKey(field)}: ${/^-?\d+$/.test(kind) ? kind : JSON.stringify(kind)}`)
    .join(', ');
  const options: string[] = [];
  if (draft.name) options.push(`name: ${JSON.stringify(draft.name)}`);
  if (draft.unique) options.push('unique: true');
  if (draft.sparse) options.push('sparse: true');
  if (draft.hidden) options.push('hidden: true');
  if (draft.ttlSeconds != null) options.push(`expireAfterSeconds: ${draft.ttlSeconds}`);
  const partial = draft.partialFilter.trim();
  if (partial) options.push(`partialFilterExpression: ${partial}`);
  const call = `${collectionExpr(ns)}.createIndex({ ${keys} }`;
  return options.length > 0 ? `${call}, { ${options.join(', ')} })` : `${call})`;
}

/**
 * Collection and index names may both contain dots, so the SQL key's
 * `schema.index` shape would let `users` + `address.city_1` collide with
 * `users.address` + `city_1`.
 */
export function collectionIndexChangeKey(collection: Pick<CollectionSchema, 'id'>, name: string): string {
  return `index:${JSON.stringify([collection.id, name])}`;
}

/** `queue` without the collection changes staged on `connectionId` for any of `dropped`. */
export function withoutCollectionSchemaOps(
  queue: StagedSchemaChange[],
  connectionId: string,
  dropped: Namespace[],
): StagedSchemaChange[] {
  return queue.filter((change) => {
    const ns = change.document?.ns;
    if (!ns || change.connectionId !== connectionId) return true;
    return !dropped.some((d) => d.database === ns.database && d.collection === ns.collection);
  });
}

export function stagedIndexDrop(collection: CollectionSchema, name: string): StagedSchemaChange {
  const document: DocumentSchemaOp = { kind: 'dropIndex', ns: nsOf(collection), name };
  return {
    key: collectionIndexChangeKey(collection, name),
    objectKind: 'index',
    action: 'drop',
    schema: collection.database,
    name,
    parent: collection.id,
    title: `Delete index ${name}`,
    sql: documentSchemaOpPreview(document),
    transactional: false,
    warnings: [],
    document,
  };
}

export function stagedValidatorChange(
  collection: CollectionSchema,
  validator: CollectionValidator | null,
): StagedSchemaChange {
  const document: DocumentSchemaOp = { kind: 'setValidator', ns: nsOf(collection), validator };
  return {
    key: validatorChangeKey(collection),
    objectKind: 'table',
    action: validator ? 'alter' : 'drop',
    schema: collection.database,
    name: collection.name,
    title: validator
      ? `Edit validation rules on ${collection.name}`
      : `Remove validation rules from ${collection.name}`,
    sql: documentSchemaOpPreview(document),
    transactional: false,
    warnings: [],
    document,
  };
}

export type ValidatorEditState =
  | { mode: 'fields'; fields: ValidatorField[]; reject: boolean }
  | { mode: 'json'; validator: CollectionValidator };

/** The field grid when the validator is one it can show without loss; otherwise its text. */
export function validatorEditState(validator: CollectionValidator | null | undefined): ValidatorEditState {
  const simple = fieldsFromValidator(validator ?? null);
  if (simple) return { mode: 'fields', ...simple };
  return { mode: 'json', validator: validator as CollectionValidator };
}

/**
 * The validator with `text` as its body. Only the outer shape is checked here:
 * the text may use shell syntax, which the server's parser reads on apply.
 */
export function parseValidatorEdit(
  current: CollectionValidator,
  text: string,
): { validator: CollectionValidator; error?: undefined } | { error: string; validator?: undefined } {
  const schema = text.trim();
  if (!schema.startsWith('{') || !schema.endsWith('}')) {
    return { error: 'Enter the validator as a document, such as { "bsonType": "object" }.' };
  }
  return { validator: { ...current, schema } };
}

export interface SampledFieldRow {
  path: string;
  /** Whole percents: `share` of the documents that have the field, `presence` of those sampled. */
  types: { alias: string; label: string; share: number }[];
  presence: number;
}

export function sampledFieldRows(sample: FieldSample): SampledFieldRow[] {
  const percent = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);
  return sample.fields.map((field) => ({
    path: field.path,
    types: field.types.map(([alias, count]) => ({
      alias,
      label: bsonAliasLabel(alias),
      share: percent(count, field.presentIn),
    })),
    presence: percent(field.presentIn, sample.sampled),
  }));
}

/**
 * Runs the collection changes among `changes` in order and stops at the first
 * failure, so the failed change and the ones after it stay staged.
 */
export async function applyDocumentSchemaChanges(
  changes: StagedSchemaChange[],
  run: (op: DocumentSchemaOp) => Promise<void>,
): Promise<{ applied: StagedSchemaChange[]; failure: string | null }> {
  const applied: StagedSchemaChange[] = [];
  for (const change of changes) {
    if (!change.document) continue;
    try {
      await run(change.document);
    } catch (error) {
      return { applied, failure: `${change.title}: ${invokeErrorMessage(error, 'Failed to apply change')}` };
    }
    applied.push(change);
  }
  return { applied, failure: null };
}
