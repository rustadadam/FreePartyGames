// The sim's servers: `wrangler dev` (shared lifecycle with smoke) for the API and sockets, and a
// Vite dev server in front of it, so the client runs with import.meta.env.DEV (window.__fpg,
// ?autopilot=1) exactly as `npm run dev` + `npm run worker` would.
import type { ViteDevServer } from 'vite';
import { freePort, ROOT, startWrangler, stopWrangler } from '../lib/wrangler';

export interface Servers {
  /** Vite: where browsers go. */
  app: string;
  /** wrangler: direct API and sockets for the sim's own probes. */
  api: string;
  stop(): Promise<void>;
}

export async function startServers(): Promise<Servers> {
  const api = await startWrangler({ tag: 'sim' });
  process.env.FPG_WORKER_PORT = new URL(api).port;
  const { createLogger, createServer } = await import('vite');
  // Socket resets through the proxy are the sim's own chaos and page teardown, not news.
  const logger = createLogger('warn');
  const error = logger.error;
  logger.error = (msg, opts) => {
    if (!/ws proxy|ECONNRESET|EPIPE/.test(msg)) error(msg, opts);
  };
  const port = await freePort();
  let vite: ViteDevServer | null = null;
  try {
    vite = await createServer({
      root: ROOT,
      configFile: `${ROOT}/vite.config.ts`,
      customLogger: logger,
      clearScreen: false,
      server: { host: '127.0.0.1', port, strictPort: true, hmr: false, watch: null },
    });
    await vite.listen();
  } catch (err) {
    await stopWrangler();
    throw err;
  }
  const app = `http://127.0.0.1:${port}`;
  console.log(`sim: vite dev on ${app} -> wrangler ${api}`);
  return {
    app,
    api,
    async stop() {
      await vite?.close().catch(() => undefined);
      await stopWrangler();
    },
  };
}
