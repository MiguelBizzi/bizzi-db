import {StrictMode, useLayoutEffect} from 'react';
import {createRoot} from 'react-dom/client';
import { showMainWindow } from '@db/core';
import App from './App';
import { AppCrashFallback, ErrorBoundary } from './components/ErrorBoundary';
import { I18nProvider } from './i18n';
import { startAppearance } from './lib/appearance/appearance';
import { reportCrash } from './lib/crashReport';
import { useLocalePreference } from './lib/localePreference';
import { bindOverlayScroll } from './lib/overlayScroll';
import '@fontsource-variable/geist-mono';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/jetbrains-mono/wght-italic.css';
import '@fontsource-variable/geist';
import '@fontsource-variable/inter';
import '@fontsource-variable/ibm-plex-sans';
import '@fontsource-variable/fira-code';
import '@fontsource-variable/source-code-pro';
import '@fontsource-variable/source-code-pro/wght-italic.css';
import './index.css';

bindOverlayScroll(document);
const themeSettled = startAppearance();

// Errors outside rendering (handlers, effects' async work) never reach a boundary.
window.addEventListener('error', (event) => reportCrash('window', event.error ?? event.message));
window.addEventListener('unhandledrejection', (event) => reportCrash('promise', event.reason));

function Root() {
  const [locale] = useLocalePreference();
  // Not from an animation frame: those may not run while the window is hidden.
  useLayoutEffect(() => {
    themeSettled.then(showMainWindow).catch(() => {
      // There is no window in the browser preview, and in the app Rust shows it after a delay.
    });
  }, []);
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
