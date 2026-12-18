import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';

// Public site origin for the og:image URL in index.html (see docs/DEPLOY.md). Unset means a relative path.
process.env.VITE_SITE_URL ??= '';

// FPG_WORKER_PORT points the dev proxy at another wrangler port (the browser sim starts its own).
const worker = `localhost:${process.env.FPG_WORKER_PORT ?? 8787}`;

export default defineConfig({
  plugins: [preact()],
  build: { outDir: 'dist', target: 'es2020' },
  // `npm run dev` + `npm run worker` (port 8787): Vite serves the UI with HMR and forwards
  // the API and sockets to wrangler. /dev/kit.html is a kit preview (dev only, not built).
  server: {
    proxy: {
      '^/api/': `http://${worker}`,
      '^/ws/': { target: `ws://${worker}`, ws: true },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
