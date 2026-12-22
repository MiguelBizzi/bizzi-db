import { describe, expect, test } from 'bun:test';
import { tEn } from '../i18n';
import { routineActionDescriptors } from './routineActions';

describe('routineActionDescriptors', () => {
  test('lists open, edit, sql, copy, then delete after a separator', () => {
    const items = routineActionDescriptors({ t: tEn, kind: 'function', editable: true });
    expect(items.map((item) => item.id)).toEqual(['open', 'edit', 'openSql', 'copyName', 'separator', 'drop']);
    expect(items.find((item) => item.id === 'drop')).toMatchObject({
      label: 'Delete Function',
      danger: true,
    });
  });

  test('names procedures and disables edit for non-editable bodies', () => {
    const items = routineActionDescriptors({ t: tEn, kind: 'procedure', editable: false });
    expect(items.find((item) => item.id === 'edit')).toMatchObject({
      label: 'Edit Procedure',
      disabled: true,
    });
    expect(items.find((item) => item.id === 'drop')?.disabled).toBeFalsy();
  });

  test('disconnected disables everything that needs the database', () => {
    const items = routineActionDescriptors({ t: tEn, kind: 'function', editable: true, disabled: true });
    const disabled = items.filter((item) => item.disabled).map((item) => item.id);
    expect(disabled).toEqual(['edit', 'openSql', 'drop']);
  });

  test('a managed routine can be read and copied, not changed', () => {
    const items = routineActionDescriptors({ t: tEn, kind: 'function', editable: true, managed: true });
    const disabled = items.filter((item) => item.disabled).map((item) => item.id);
    expect(disabled).toEqual(['edit', 'drop']);
  });
});
