import { describe, expect, test } from 'bun:test';
import { renderToString } from 'react-dom/server';
import type { DatabaseDialect, PendingImport, PendingModifications } from '../../types';
import { I18nProvider, tEn } from '../../i18n';
import { documentChangePreview, documentScriptPreview } from '../../lib/document/documentPlan';
import { emptyPending, pendingSummary, removeChange } from '../../lib/pendingChanges';
import { PendingChangesDrawer } from './PendingChangesDrawer';

const noop = () => {};

function render(dialect: DatabaseDialect, pending: Record<string, PendingModifications>): string {
  const documents = dialect === 'MongoDB';
  return renderToString(
    <I18nProvider locale="en">
      <PendingChangesDrawer
        isOpen
        pendingByTable={pending}
        schemaChanges={[]}
        tables={[]}
        dialect={dialect}
        applyingKey={null}
        applyingAll={false}
        statusMessage={null}
        errorMessage={null}
        onClose={noop}
        onApprove={noop}
        onCancel={noop}
        onApproveAll={noop}
        onCancelAll={noop}
        onApproveSchema={noop}
        onCancelSchema={noop}
        changePreview={documents ? (bundle, ref) => documentChangePreview(bundle, ref, pending) : undefined}
        scriptPreview={documents ? (bundles) => documentScriptPreview(bundles, pending) : undefined}
      />
    </I18nProvider>,
  );
}

const emptyAndImport = (payload: PendingImport['payload']): Record<string, PendingModifications> => ({
  'shop.users': {
    updates: [],
    inserts: [],
    deletes: [],
    tableAction: 'truncate',
    imports: [{ id: 'i', fileName: 'users.csv', rowCount: 1200, columns: ['a'], sample: [{ a: 'x' }], payload }],
  },
});

describe('PendingChangesDrawer', () => {
  test('opens on a document engine', () => {
    expect(render('MongoDB', {})).toContain('No pending changes');
    expect(render('MongoDB', emptyAndImport({ kind: 'documents', documents: ['{}'] }))).toContain(
      '1,200 rows from users.csv',
    );
  });

  test('an import whose sampled rows were inserted shows no empty table', () => {
    const pending = emptyAndImport({ kind: 'documents', documents: ['{}'] });
    expect(render('MongoDB', pending)).toContain('<table');
    pending['shop.users'].imports![0].sample = [];
    expect(render('MongoDB', pending)).not.toContain('<table');
  });

  test('a sample tells a missing field, NULL, DEFAULT and empty text apart', () => {
    const pending = emptyAndImport({ kind: 'documents', documents: ['{}'] });
    const [item] = pending['shop.users'].imports!;
    item.columns = ['a', 'constructor'];
    item.sample = [{ a: null }, { a: '' }, { a: 'DEFAULT' }, { a: { default: true } }];
    const cells = [...render('MongoDB', pending).matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(([, cell]) => cell);
    const values = cells.filter((_, i) => i % 2 === 0);
    expect(new Set([...values, cells[1]]).size).toBe(5);
    expect(values[2]).toBe('DEFAULT');
    expect(values[3]).toContain('italic');
  });

  test('a wide sample mounts only the columns near the viewport', () => {
    const pending = emptyAndImport({ kind: 'documents', documents: ['{}'] });
    const [item] = pending['shop.users'].imports!;
    item.columns = Array.from({ length: 4000 }, (_, i) => `c${i}`);
    item.sample = [Object.fromEntries(item.columns.map((column) => [column, 'x']))];
    expect(render('MongoDB', pending).match(/<td/g)!.length).toBeLessThan(40);
  });

  test('an import beside a staged empty waits for Approve all', () => {
    const statements = ["INSERT INTO t (a) VALUES\n('x');"];
    const html = render('MySQL', emptyAndImport({ kind: 'sql', statements, identityInsert: false }));
    expect(html).toContain('1,200 rows from users.csv');
    expect(html).toContain('Approve all to empty the table first');
    expect(html).toContain('Emptying a table commits immediately');
  });

  test('an edit of a row staged for delete has no card until the delete is cancelled', () => {
    const edit = (key: number, newValue: string) => ({
      rowId: key,
      primaryKeyValue: key,
      columnName: 'name',
      oldValue: 'a',
      newValue,
    });
    const pending = {
      ...emptyPending(),
      updates: [edit(5, 'hidden-edit'), edit(6, 'other-edit')],
      deletes: [{ rowId: 5, primaryKeyValue: 5, rowData: {} }],
    };
    const group = (count: number) => tEn('pending.groups.updates', { count: String(count) });
    const html = render('PostgreSQL', { users: pending });
    expect(html).not.toContain('hidden-edit');
    expect(html).toContain('other-edit');
    expect(html).toContain(group(1));
    expect(html).toContain(pendingSummary(2));

    const cancelled = render('PostgreSQL', {
      users: removeChange(pending, { kind: 'delete', tableId: 'users', rowId: '5' }),
    });
    expect(cancelled).toContain('hidden-edit');
    expect(cancelled).toContain(group(2));
    expect(cancelled).toContain(pendingSummary(2));
  });
});
