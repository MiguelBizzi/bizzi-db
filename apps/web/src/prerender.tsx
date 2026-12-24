import type { Locale } from '@db/i18n';
import { renderToString } from 'react-dom/server';
import App from './App';
import { I18nProvider } from './i18n';

const EMPTY_ROOT = '<div id="root"></div>';

export function renderApp(locale: Locale): string {
  return renderToString(
    <I18nProvider locale={locale}>
      <App />
    </I18nProvider>,
  );
}

export function injectApp(html: string, markup: string): string {
  const parts = html.split(EMPTY_ROOT);
  if (parts.length !== 2) {
    throw new Error(`prerender: expected exactly one ${EMPTY_ROOT} in the page, found ${parts.length - 1}`);
  }
  return `${parts[0]}<div id="root">${markup}</div>${parts[1]}`;
}
