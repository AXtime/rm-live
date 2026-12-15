// SPDX-License-Identifier: AGPL-3.0-only
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

// In dev, Vite serves the app and forwards API and socket traffic to the Node server.
// scripts/dev.js works out the server's address from its config and passes it in; running Vite
// on its own falls back to RMLIVE_PORT or the default port. The proxy keeps the Host header, so
// the server still sees which club subdomain (for example nwr.localhost) the page is on.
const target =
  process.env.RMLIVE_DEV_PROXY_TARGET || `http://localhost:${process.env.RMLIVE_PORT || '3000'}`;

// 5180 rather than Vite's usual 5173, which other projects' dev servers tend to hold.
// RMLIVE_WEB_PORT picks another; scripts/dev.js passes it in.
export const WEB_PORT = Number(process.env.RMLIVE_WEB_PORT || 5180);

export default defineConfig({
  plugins: [vue()],
  // A dev server on another port (a settings profile beside the usual one) keeps its own
  // dependency cache, so two never rewrite the same files.
  cacheDir: WEB_PORT === 5180 ? 'node_modules/.vite' : `node_modules/.vite-${WEB_PORT}`,
  server: {
    port: WEB_PORT,
    strictPort: true,
    // live.localhost and every club's <slug>.localhost.
    allowedHosts: ['.localhost'],
    proxy: {
      '/api': { target },
      '/socket.io': { target, ws: true },
      // Photo files with disk storage (L19), served on the platform host.
      '/photo-files': { target },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
  },
});
