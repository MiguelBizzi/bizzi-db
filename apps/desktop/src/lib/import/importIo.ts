import {
  documentsCheck,
  documentsSampleFields,
  importParse,
  importPickFile,
  importRelease,
  importRows,
} from '@db/core';
import { collectionTable, filterColumns, NO_FIELDS_SEEN } from '../document/collectionTable';
import type { ImportSessionIo } from './importSession';
import type { ImportTarget } from './importTarget';

const SAMPLE_SIZE = 200;

export function importIo(connectionId: string, target: ImportTarget): ImportSessionIo {
  return {
    pick: importPickFile,
    parse: importParse,
    rows: importRows,
    release: importRelease,
    check: documentsCheck,
    knownFields: async () => {
      if (target.kind === 'table') return [];
      const { collection } = target;
      const ns = { database: collection.database, collection: collection.name };
      const sample = await documentsSampleFields(connectionId, ns, SAMPLE_SIZE);
      return filterColumns(collectionTable(collection, NO_FIELDS_SEEN, [], sample).table, sample);
    },
  };
}
