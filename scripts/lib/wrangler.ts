// Shared `wrangler dev` lifecycle for the local scripts (smoke, sim): a free port, the whole
// process group (npx -> wrangler -> workerd) started detached and always stopped on exit.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '../..');

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function freePort(): Promise<number> {
  return new Promise((ok, fail) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', fail);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as { port: number };
      srv.close(() => ok(port));
    });
  });
}

let wrangler: ChildProcess | null = null;
const wranglerLog: string[] = [];

/** The last lines wrangler printed, for failure reports. */
export function wranglerLogTail(chars = 3000): string {
  return wranglerLog.join('').slice(-chars);
}

/** Signals the whole wrangler process group (npx -> wrangler -> workerd). False if it is gone. */
function signalGroup(pid: number, sig: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-pid, sig);
    return true;
  } catch {
    return false;
  }
}

function killWrangler(): void {
  if (wrangler?.pid) signalGroup(wrangler.pid, 'SIGTERM');
  wrangler = null;
}

/** SIGTERM the wrangler process group, wait until every process in it exits, SIGKILL after 5 s. */
export async function stopWrangler(): Promise<void> {
  const pid = wrangler?.pid;
  if (!pid) return;
  killWrangler();
  for (let waited = 0; waited < 5000; waited += 100) {
    if (!signalGroup(pid, 0)) return;
    await sleep(100);
  }
  signalGroup(pid, 'SIGKILL');
}

process.on('exit', killWrangler);
for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    killWrangler();
    process.exit(130);
  });
}

/**
 * Starts `wrangler dev --var DEV_BOTS:1` on a free port and resolves with its base URL once the
 * API answers. Builds dist/ first if it is missing (the assets binding needs the directory).
 */
export async function startWrangler({ tag, readyTimeoutMs = 90_000 }: { tag: string; readyTimeoutMs?: number }): Promise<string> {
  if (!existsSync(resolve(ROOT, 'dist/index.html'))) {
    console.log(`${tag}: dist/ missing, running vite build`);
    const b = spawnSync('npx', ['vite', 'build'], { cwd: ROOT, stdio: 'inherit' });
    if (b.status !== 0) throw new Error('vite build failed');
  }
  const port = await freePort();
  const inspector = await freePort();
  const args = ['wrangler', 'dev', '--port', String(port), '--ip', '127.0.0.1', '--inspector-port', String(inspector), '--var', 'DEV_BOTS:1', '--log-level', 'warn'];
  console.log(`${tag}: starting wrangler dev on :${port}`);
  wrangler = spawn('npx', args, {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1', NO_COLOR: '1' },
  });
  const keep = (d: Buffer) => {
    wranglerLog.push(d.toString());
    if (wranglerLog.length > 200) wranglerLog.shift();
  };
  wrangler.stdout?.on('data', keep);
  wrangler.stderr?.on('data', keep);
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + readyTimeoutMs;
  while (Date.now() < deadline) {
    if (!wrangler || wrangler.exitCode !== null) break;
    try {
      const res = await fetch(`${base}/api/rooms/ABCD`);
      if (res.status === 404 || res.ok) return base;
    } catch {
      // not up yet
    }
    await sleep(500);
  }
  throw new Error(`wrangler dev did not become ready:\n${wranglerLogTail()}`);
}
