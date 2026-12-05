// Worker entry: tiny router. Static assets (with SPA fallback) are served by the
// assets binding; only /api/* and /ws/* reach this code (run_worker_first).
import { serverGames } from '../games/registry.server';
import { generateCode, isValidCode, normalizeCode } from '../shared/roomCode';
import { TELEMETRY_MAX_BYTES, TelemetrySchema } from '../shared/telemetry';
import type { Env, RoomInfo } from './env';

export { RoomDO } from './RoomDO';

const CREATE_ATTEMPTS = 8;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}

function roomStub(env: Env, code: string) {
  return env.ROOMS.get(env.ROOMS.idFromName(code));
}

/** Accepts any case; returns the canonical code or null. */
function codeParam(raw: string): string | null {
  const code = normalizeCode(raw);
  return isValidCode(code) ? code : null;
}

/**
 * POST /api/t: one anonymous field-telemetry summary (docs/ANALYTICS.md). Validated, written to
 * Analytics Engine, never near a room. 204 when written, 400 for anything malformed.
 */
async function telemetry(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (Number(request.headers.get('content-length') ?? 0) > TELEMETRY_MAX_BYTES) return json({ error: 'too_large' }, 400);
  // A body stream that errors (client aborted mid-upload) is a bad request, never a 500.
  const text = await readCapped(request, TELEMETRY_MAX_BYTES).catch(() => undefined);
  if (text === undefined) return json({ error: 'bad_body' }, 400);
  if (text === null) return json({ error: 'too_large' }, 400);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: 'bad_json' }, 400);
  }
  const parsed = TelemetrySchema.safeParse(body);
  const known = parsed.success && (parsed.data.g === 'lobby' || Object.prototype.hasOwnProperty.call(serverGames, parsed.data.g));
  if (!parsed.success || !known) return json({ error: 'bad_payload' }, 400);
  const t = parsed.data;
  try {
    // blob1 'telemetry' keeps these rows out of the usage queries (blob1 'start' / 'end').
    env.USAGE.writeDataPoint({
      blobs: ['telemetry', t.g, t.d, t.r, t.t],
      doubles: [t.manual, t.resume, t.pageshow, t.online, t.silent, t.ackOverdue, t.staleMs, t.catchUpMs, t.reloads, t.snags, t.timeouts],
      indexes: ['fpg-telemetry'],
    });
  } catch (err) {
    console.warn('telemetry write failed', err);
  }
  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
}

/** The body as text, or null once it passes `max` bytes (stops reading there). */
async function readCapped(request: Request, max: number): Promise<string | null> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder().decode(all);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/t') return telemetry(request, env);

    if (pathname === '/api/rooms') {
      if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
      for (let i = 0; i < CREATE_ATTEMPTS; i++) {
        const code = generateCode();
        if (await roomStub(env, code).claim(code)) return json({ code }, 201);
      }
      return json({ error: 'no_free_code' }, 503);
    }

    const info = pathname.match(/^\/api\/rooms\/([^/]+)$/);
    if (info && request.method === 'GET') {
      const code = codeParam(info[1]);
      const empty: RoomInfo = { exists: false, hasScreen: false, playerCount: 0, phase: null };
      if (!code) return json(empty, 404);
      const result = await roomStub(env, code).info();
      return json(result, result.exists ? 200 : 404);
    }

    const ws = pathname.match(/^\/ws\/([^/]+)$/);
    if (ws) {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return json({ error: 'expected_websocket' }, 426);
      const code = codeParam(ws[1]);
      if (!code) return json({ error: 'bad_code' }, 404);
      return roomStub(env, code).fetch(request);
    }

    if (pathname.startsWith('/api/') || pathname.startsWith('/ws/')) return json({ error: 'not_found' }, 404);
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
