/**
 * A mongosh `find` for `filter`, the shell text of a filter document; empty finds everything.
 * Always `getCollection`: `db.<name>` resolves to a Database member (`stats`, `constructor`…) first.
 */
export function findCommandText(collection: string, filter: string): string {
  return `db.getCollection(${JSON.stringify(collection)}).find(${filter.trim() || '{}'})`;
}
