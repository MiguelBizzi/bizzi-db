import { loadStoredLocale } from '@db/i18n';
import { inject } from '@vercel/analytics';
import { StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import App from './App';
import { I18nProvider } from './i18n';
import { localeFromPath, rootRedirect } from './lib/localeRoute';
import './index.css';

const redirect = rootRedirect({
  pathname: location.pathname,
  stored: loadStoredLocale(),
  languages: navigator.languages,
});

if (redirect) {
  location.replace(redirect + location.search + location.hash);
} else {
  const locale = localeFromPath(location.pathname) ?? 'en';
  document.documentElement.lang = locale;
  const root = document.getElementById('root')!;
  const app = (
    <StrictMode>
      <I18nProvider locale={locale}>
        <App />
      </I18nProvider>
    </StrictMode>
  );
  // `vite dev` serves an empty root; only built pages are prerendered.
  if (root.hasChildNodes()) hydrateRoot(root, app);
  else createRoot(root).render(app);

  if (import.meta.env.PROD) inject({ mode: 'production' });
}
