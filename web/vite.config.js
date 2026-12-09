// SPDX-License-Identifier: AGPL-3.0-only
import vue from '@vitejs/plugin-vue';
import { defineConfig } from 'vite';

// In dev, Vite serves the app and forwards API and socket traffic to the Node server.
// scripts/dev.js works out the server's address from its config and passes it in; running Vite
// on its own falls back to RMLIVE_PORT or the default port. The proxy keeps the Host header, so
// the server still sees which club subdomain (for example nwr.localhost) the page is on.
const target =
  process.env.RMLIVE_DEV_PROXY_TARGET || `http://localhost:${process.env.RMLIVE_PORT || '3000'}`;

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    strictPort: true,
    // live.localhost and every club's <slug>.localhost.
    allowedHosts: ['.localhost'],
    proxy: {
      '/api': { target },
      '/socket.io': { target, ws: true },
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
  },
});
