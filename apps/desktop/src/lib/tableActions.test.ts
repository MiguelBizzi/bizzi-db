import { describe, expect, test } from 'bun:test';
import { tEn } from '../i18n';
import { tableActionDescriptors } from './tableActions';

describe('tableActionDescriptors', () => {
  test('lists open, sql, edit, copy, then empty and delete after a separator', () => {
    const ids = tableActionDescriptors({ t: tEn, isView: false }).map((item) => item.id);
    expect(ids).toEqual([
      'open',
      'openSql',
      'edit',
      'newIndex',
      'import',
      'copySchema',
      'separator',
      'empty',
      'delete',
    ]);
  });

  test('marks empty and delete as danger', () => {
    const items = tableActionDescriptors({ t: tEn, isView: false });
    expect(items.find((item) => item.id === 'empty')).toMatchObject({
      label: 'Empty Table',
      danger: true,
      disabled: false,
    });
    expect(items.find((item) => item.id === 'delete')).toMatchObject({
      label: 'Delete Table',
      danger: true,
      disabled: false,
    });
  });

  test('views can be edited and deleted but not emptied', () => {
    const items = tableActionDescriptors({ t: tEn, isView: true });
    expect(items.find((item) => item.id === 'empty')?.disabled).toBe(true);
    expect(items.find((item) => item.id === 'delete')).toMatchObject({
      label: 'Delete View',
      disabled: false,
    });
    expect(items.find((item) => item.id === 'edit')?.label).toBe('Edit View');
    expect(items.find((item) => item.id === 'copySchema')?.label).toBe('Copy View Definition');
    expect(items.find((item) => item.id === 'open')?.disabled).toBeFalsy();
    expect(items.find((item) => item.id === 'edit')?.disabled).toBeFalsy();
    expect(items.find((item) => item.id === 'newIndex')?.disabled).toBe(true);
  });

  test('import is off for views and for tables whose rows cannot change', () => {
    const entry = (opts: { isView?: boolean; managed?: boolean; rowsReadOnly?: boolean }) =>
      tableActionDescriptors({ t: tEn, ...opts }).find((item) => item.id === 'import');
    expect(entry({})).toMatchObject({ label: 'Import…', disabled: false });
    expect(entry({ managed: true })?.disabled).toBe(false);
    expect(entry({ isView: true })?.disabled).toBe(true);
    expect(entry({ managed: true, rowsReadOnly: true })?.disabled).toBe(true);
  });

  test('omits edit when hideEdit is set', () => {
    const ids = tableActionDescriptors({ t: tEn, isView: false, hideEdit: true }).map(
      (item) => item.id
    );
    expect(ids).not.toContain('edit');
    expect(ids).not.toContain('newIndex');
    expect(ids).toContain('open');
    expect(ids).toContain('copySchema');
  });
});
