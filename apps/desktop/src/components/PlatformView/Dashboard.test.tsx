import { describe, expect, test } from 'bun:test';
import { SUPPORTED_LOCALES } from '@db/i18n';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider, translatorFor } from '../../i18n';
import { BucketLink, DashboardContext, dashboardItems, PageLink } from './Dashboard';

describe('the links to the dashboard', () => {
  test('have an accessible name that holds the text one sees', () => {
    for (const locale of SUPPORTED_LOCALES) {
      const html = renderToStaticMarkup(
        <I18nProvider locale={locale}>
          <DashboardContext value={{ projectRef: 'abcdefghijklmnopqrst', open: () => {} }}>
            <BucketLink id="a" name="avatars" />
            <PageLink page="backups" short />
            <PageLink page="dataApi" />
          </DashboardContext>
        </I18nProvider>,
      );
      const buttons = [...html.matchAll(/<button[^>]*aria-label="([^"]*)"[^>]*>([^<]*)/g)];
      expect(buttons).toHaveLength(3);
      for (const [, name, text] of buttons) expect(name).toContain(text);
      expect(buttons[0]![1]).toContain('avatars');
    }
  });

  test('only the project home shows the shortcut of the command that opens it', () => {
    const { t } = translatorFor('en');
    const hints = dashboardItems(['home', 'general'], t, () => {}).map(({ hint }) => Boolean(hint));
    expect(hints).toEqual([true, false]);
  });
});
