const PROPERTY_NAME = /^[A-Za-z_$][\w$]*$/;

// mongosh resolves `db.<name>` to the Database method of that name before any collection.
const DATABASE_METHODS = new Set([
  'adminCommand',
  'aggregate',
  'auth',
  'createCollection',
  'createView',
  'currentOp',
  'dropDatabase',
  'getCollection',
  'getCollectionInfos',
  'getCollectionNames',
  'getMongo',
  'getName',
  'getSiblingDB',
  'hello',
  'help',
  'hostInfo',
  'killOp',
  'logout',
  'runCommand',
  'serverStatus',
  'stats',
  'version',
  'watch',
]);

function collectionRef(name: string): string {
  return PROPERTY_NAME.test(name) && !DATABASE_METHODS.has(name)
    ? `db.${name}`
    : `db.getCollection(${JSON.stringify(name)})`;
}

/** A mongosh `find` for `filter`, the shell text of a filter document; empty finds everything. */
export function findCommandText(collection: string, filter: string): string {
  return `${collectionRef(collection)}.find(${filter.trim() || '{}'})`;
}
