import { describe, expect, test } from 'bun:test';
import { createFormatters } from '@db/i18n';
import type { PlatformItem } from '@db/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider, tEn } from '../../i18n';
import type { TableSchema } from '../../types';
import { SecurityCard } from './SecurityCard';

const item = (kind: string, name: string, details: Record<string, string> = {}): PlatformItem => ({
  kind,
  name,
  schema: 'public',
  details,
});
const section = {
  id: 'security',
  metrics: [],
  items: [
    item('openTable', 'notes'),
    item('bypassView', 'titles'),
    item('materializedView', 'totals'),
    item('definerFunction', 'f', { arguments: '', inputTypes: '', argumentTypes: '', roles: 'anon', fixedSearchPath: 'false' }),
    item('noPolicyTable', 'notes'),
  ],
};
const tables = [
  { id: 't', schema: 'public', name: 'notes', columns: [], indexes: [], foreignKeys: [], rowSecurity: false },
] as unknown as TableSchema[];

function buttons({ disabled = false, serverVersionNum = 170000 }) {
  const html = renderToStaticMarkup(
    <I18nProvider locale="en">
      <SecurityCard
        section={section}
        tables={tables}
        serverVersionNum={serverVersionNum}
        changes={{
          context: { dialect: 'Supabase', t: tEn, format: createFormatters('en') },
          staged: [],
          disabled,
          run: () => {},
        }}
        onNewPolicy={() => {}}
      />
    </I18nProvider>,
  );
  return [...html.matchAll(/<button([^>]*)>([^<]*)/g)].map(([, attributes, label]) => ({
    label,
    enabled: !/ disabled=/.test(attributes),
  }));
}

describe('the buttons of the security findings', () => {
  const labels = ['Enable RLS', 'Apply policies', 'Revoke access', 'Set search_path', 'Revoke access', 'Add policy'];

  test('work while the overview is current, and none does while it is not', () => {
    expect(buttons({})).toEqual(labels.map((label) => ({ label, enabled: true })));
    expect(buttons({ disabled: true })).toEqual(labels.map((label) => ({ label, enabled: false })));
  });

  test('views can apply policies from PostgreSQL 15 on', () => {
    const offered = (serverVersionNum: number) =>
      buttons({ serverVersionNum }).some(({ label }) => label === 'Apply policies');
    expect(offered(140012)).toBe(false);
    expect(offered(150000)).toBe(true);
  });
});
