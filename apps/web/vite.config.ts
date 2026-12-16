import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import rootPackage from '../../package.json';
import { localizedPages } from './vite/localizedPages';

// Keeps the JSON-LD softwareVersion in lockstep with the release version.
const appVersion: Plugin = {
  name: 'app-version',
  transformIndexHtml: (html) =>
    html.replaceAll('%APP_VERSION%', rootPackage.version),
};

// Absolute origin for hreflang alternates (e.g. https://example.com); empty keeps them root-relative.
const siteOrigin = (process.env.SITE_ORIGIN ?? '').replace(/\/$/, '');

const missingOriginWarning: Plugin = {
  name: 'site-origin-warning',
  apply: 'build',
  buildStart() {
    if (siteOrigin === '') {
      this.warn(
        'SITE_ORIGIN is not set: hreflang and sitemap URLs will be root-relative, which search engines ignore. Set SITE_ORIGIN to the production origin (e.g. https://example.com).',
      );
    }
  },
};

export default defineConfig({
  plugins: [react(), tailwindcss(), appVersion, localizedPages(siteOrigin), missingOriginWarning],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  server: {
    port: 5173,
  },
});
