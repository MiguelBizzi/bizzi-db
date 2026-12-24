import { engineMeta } from '@db/database';
import type { DatabaseDialect, TableSchema } from '@db/shared';
import type { SelectOption } from '../components/ui/Select';
import type { T } from '../i18n';
import { primaryKeyColumns } from './rowKey';

/** `USER` is every schema the platform does not own. */
export type SchemaScope = 'ALL' | 'USER' | { schema: string };

type Scoped = { schema: string; managed?: boolean };

const SCHEMA_PREFIX = 'schema:';

const hasManaged = (objects: Scoped[]) => objects.some((object) => object.managed);

const uniqueSchemas = (objects: Scoped[]) => Array.from(new Set(objects.map((object) => object.schema)));

/** `selected` is the user's pick, which may be left over from a schema or connection that is gone. */
export function resolveSchemaScope(selected: SchemaScope | null, objects: Scoped[]): SchemaScope {
  const fallback: SchemaScope = hasManaged(objects) ? 'USER' : 'ALL';
  if (selected === null) return fallback;
  if (selected === 'ALL') return selected;
  if (selected === 'USER') return fallback;
  return objects.some((object) => object.schema === selected.schema) ? selected : fallback;
}

export function inScope(scope: SchemaScope, object: Scoped): boolean {
  if (scope === 'ALL') return true;
  if (scope === 'USER') return !object.managed;
  return object.schema === scope.schema;
}

/** Schemas new objects can go into. */
export function creatableSchemas(objects: Scoped[]): string[] {
  const managed = new Set(objects.filter((object) => object.managed).map((object) => object.schema));
  return uniqueSchemas(objects).filter((schema) => !managed.has(schema));
}

/** A platform database can hold nothing of the user's in its default schema yet, which must still be offered. */
export function designerSchemas(objects: Scoped[], defaultSchema: string): string[] {
  const own = creatableSchemas(objects);
  const missingDefault = hasManaged(objects) && defaultSchema !== '' && !own.includes(defaultSchema);
  return missingDefault ? [defaultSchema, ...own] : own;
}

export function managedByMessage(dialect: DatabaseDialect, t: T): string {
  return t('schema.managedByPlatform', { engine: engineMeta(dialect)?.label ?? dialect });
}

/** Unknown state is not "off", so only an explicit `false` is flagged. */
export function rowSecurityBadge(table: TableSchema, defaultSchema: string): 'off' | null {
  const own = !table.managed && !table.isView && table.schema === defaultSchema;
  return own && table.rowSecurity === false ? 'off' : null;
}

export function hasNoOwnTables(scope: SchemaScope, tables: Scoped[], search: string): boolean {
  return scope === 'USER' && search === '' && !tables.some((table) => inScope(scope, table));
}

export function schemaSelectValue(scope: SchemaScope): string {
  return typeof scope === 'string' ? scope : SCHEMA_PREFIX + scope.schema;
}

export function schemaFromSelectValue(value: string): SchemaScope {
  return value === 'ALL' || value === 'USER' ? value : { schema: value.slice(SCHEMA_PREFIX.length) };
}

export function schemaScopeOptions(objects: Scoped[], t: T, engine: string): SelectOption[] {
  const own = creatableSchemas(objects);
  const managed = uniqueSchemas(objects).filter((schema) => !own.includes(schema));
  const option = (schema: string, label: string) => ({ value: schemaSelectValue({ schema }), label });
  return [
    ...(hasManaged(objects) ? [{ value: 'USER', label: t('shell.sidebar.yourSchemas') }] : []),
    { value: 'ALL', label: t('shell.sidebar.allSchemas') },
    ...own.map((schema) => option(schema, schema)),
    ...managed.map((schema) => option(schema, `${schema} (${engine})`)),
  ];
}

export function isStructureLocked(
  tables: { id: string; managed?: boolean }[] | undefined,
  tableId: string | undefined,
): boolean {
  return Boolean(tables?.find((table) => table.id === tableId)?.managed);
}

/** Why existing rows cannot be edited or deleted. Unlike `rowsReadOnly`, a missing key still allows inserts. */
export function rowsLockedReason(
  table: Parameters<typeof rowsReadOnlyReason>[0] & Pick<TableSchema, 'columns' | 'isView'>,
  t: T,
): string | undefined {
  const readOnly = rowsReadOnlyReason(table, t);
  if (readOnly) return readOnly;
  if (primaryKeyColumns(table).length > 0) return undefined;
  return t(table.isView ? 'lib.queryResult.view' : 'table.toolbar.noPrimaryKey');
}

export function rowsReadOnlyReason(
  table: { schema: string; name: string; rowsReadOnly?: boolean },
  t: T,
): string | undefined {
  if (!table.rowsReadOnly) return undefined;
  const holdsFiles = table.schema === 'storage' && table.name === 'objects';
  return t(holdsFiles ? 'table.toolbar.storedFilesReadOnly' : 'table.toolbar.platformReadOnly');
}
