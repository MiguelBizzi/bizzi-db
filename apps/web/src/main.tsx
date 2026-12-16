import { loadStoredLocale } from '@db/i18n';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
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
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <I18nProvider locale={locale}>
        <App />
      </I18nProvider>
    </StrictMode>,
  );
}
