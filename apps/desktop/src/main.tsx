import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App';
import { AppCrashFallback, ErrorBoundary } from './components/ErrorBoundary';
import { I18nProvider } from './i18n';
import { startAppearance } from './lib/appearance/appearance';
import { reportCrash } from './lib/crashReport';
import { useLocalePreference } from './lib/localePreference';
import { bindOverlayScroll } from './lib/overlayScroll';
import './index.css';

bindOverlayScroll(document);
startAppearance();

// Errors outside rendering (handlers, effects' async work) never reach a boundary.
window.addEventListener('error', (event) => reportCrash('window', event.error ?? event.message));
window.addEventListener('unhandledrejection', (event) => reportCrash('promise', event.reason));

function Root() {
  const [locale] = useLocalePreference();
  return (
    <I18nProvider locale={locale}>
      <ErrorBoundary source="root" fallback={AppCrashFallback}>
        <App />
      </ErrorBoundary>
    </I18nProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
