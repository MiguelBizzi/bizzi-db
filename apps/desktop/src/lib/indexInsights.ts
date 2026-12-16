import type { Formatters } from '@db/i18n';
import { tEn, type T } from '../i18n';
import type { IndexDefinition, TableSchema } from '../types';

export interface IndexInsight {
  kind: 'invalid' | 'unused' | 'redundant';
  /** Short badge text. */
  label: string;
  message: string;
}

function formatBytes(bytes: number, format?: Formatters): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['kB', 'MB', 'GB', 'TB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = { maximumFractionDigits: value < 10 ? 1 : 0 };
  const text = format ? format.number(value, digits) : value.toLocaleString('en-US', digits);
  return `${text} ${units[unit]}`;
}

export { formatBytes as formatIndexSize };

function keySignature(index: IndexDefinition): string[] {
  if (index.keys?.length) {
    return index.keys.map(
      (key) =>
        `${key.isExpression ? 'expr' : 'col'}:${key.expression}:${key.descending}:${key.nullsFirst ?? ''}:${key.opclass ?? ''}:${key.collation ?? ''}`
    );
  }
  return index.columns.map((column) => `col:${column}:false:::`);
}

function enforces(index: IndexDefinition): boolean {
  return index.isUnique || Boolean(index.isPrimary) || Boolean(index.constraint);
}

/**
 * Another index whose leading keys are this one's keys, with the same method
 * and predicate, can serve every lookup this one can.
 */
function coveringIndex(index: IndexDefinition, others: IndexDefinition[]): IndexDefinition | undefined {
  if (enforces(index) || index.isValid === false) return undefined;
  const keys = keySignature(index);
  if (keys.length === 0) return undefined;
  return others.find((other) => {
    if (other.name === index.name || other.isValid === false) return false;
    if (other.type !== index.type || (other.predicate ?? '') !== (index.predicate ?? '')) return false;
    const otherKeys = keySignature(other);
    if (otherKeys.length < keys.length) return false;
    // Two identical non-enforcing indexes: flag only the later one.
    if (otherKeys.length === keys.length && !enforces(other) && other.name > index.name) return false;
    return keys.every((key, i) => key === otherKeys[i]);
  });
}

export function indexInsights(
  table: TableSchema,
  options?: { invalidIndexes?: boolean },
  t: T = tEn,
  format?: Formatters,
): Map<string, IndexInsight[]> {
  const invalidIndexes = options?.invalidIndexes !== false;
  const result = new Map<string, IndexInsight[]>();
  for (const index of table.indexes) {
    const insights: IndexInsight[] = [];
    if (invalidIndexes && index.isValid === false) {
      insights.push({
        kind: 'invalid',
        label: t('lib.indexInsights.invalid.label'),
        message: t('lib.indexInsights.invalid.message'),
      });
    }
    const covering = coveringIndex(index, table.indexes);
    if (covering) {
      insights.push({
        kind: 'redundant',
        label: t('lib.indexInsights.redundant.label'),
        message: t('lib.indexInsights.redundant.message', { name: covering.name }),
      });
    }
    if (index.scans === 0 && !enforces(index) && index.isValid !== false) {
      insights.push({
        kind: 'unused',
        label: t('lib.indexInsights.unused.label'),
        message: index.sizeBytes
          ? t('lib.indexInsights.unused.messageWithSize', { size: formatBytes(index.sizeBytes, format) })
          : t('lib.indexInsights.unused.message'),
      });
    }
    if (insights.length > 0) result.set(index.name, insights);
  }
  return result;
}

export function describeIndex(index: IndexDefinition, t: T = tEn): string {
  const keys = index.keys?.length
    ? index.keys.map((key) => (key.isExpression ? `(${key.expression})` : key.expression))
    : index.columns;
  const parts: string[] = [];
  if (index.constraint?.kind === 'primary' || index.isPrimary) parts.push(t('lib.indexInsights.describe.primary'));
  else if (index.constraint?.kind === 'exclusion') parts.push(t('lib.indexInsights.describe.exclusion'));
  else if (index.isUnique) parts.push(t('lib.indexInsights.describe.unique'));
  else parts.push(t('lib.indexInsights.describe.lookups'));
  parts.push(t('lib.indexInsights.describe.on', { keys: keys.join(', ') }));
  if (index.predicate) parts.push(t('lib.indexInsights.describe.where', { predicate: index.predicate }));
  let text = parts.join(' ');
  if (index.includeColumns?.length) {
    text += `; ${t('lib.indexInsights.describe.include', { columns: index.includeColumns.join(', ') })}`;
  }
  return `${text}.`;
}
