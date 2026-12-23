import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import rootPackage from '../../package.json';
import { SITE_ORIGIN } from './src/lib/origin';
import { localizedPages } from './vite/localizedPages';

// Keeps the JSON-LD softwareVersion in lockstep with the release version.
const appVersion: Plugin = {
  name: 'app-version',
  transformIndexHtml: (html) =>
    html.replaceAll('%APP_VERSION%', rootPackage.version),
};

export default defineConfig({
  plugins: [react(), tailwindcss(), appVersion, localizedPages(SITE_ORIGIN)],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
  build: {
    // Inlining the small subsets would put fonts most visitors never need into the stylesheet.
    assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined),
  },
  server: {
    port: 5173,
  },
});
