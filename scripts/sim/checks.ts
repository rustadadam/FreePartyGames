// The sim's checks: layout (overflow, data-must-see), sync (every page reaches the server's
// lobby within SYNC_MS) and chaos (a phone loses its connection, then must catch up in CHAOS_MS).
import type { Page } from 'playwright';
import WebSocket from 'ws';
import type { FpgLogEntry } from '../../src/client/dev/simHooks';
import type { Lobby } from '../../src/shared/types';
import type { FpgState, Party, SimPage } from './party';

export const SYNC_MS = 2_000;
export const CHAOS_MS = 3_000;

export interface Failure {
  game: string;
  check: 'overflow' | 'must-see' | 'console' | 'snag' | 'sync' | 'chaos' | 'flow';
  page: string;
  phase?: string;
  viewport?: string;
  detail: string;
  shot?: string;
}

// ---------- layout ----------

/** Runs in the page: horizontal overflow, and data-must-see elements outside the viewport or clipped. */
export function layoutProblems(page: Page): Promise<Array<{ check: 'overflow' | 'must-see'; detail: string }>> {
  return page.evaluate(() => {
    const out: Array<{ check: 'overflow' | 'must-see'; detail: string }> = [];
    const de = document.documentElement;
    const vw = de.clientWidth;
    const vh = window.innerHeight;
    const describe = (el: Element) => {
      const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).slice(0, 3).join('.')}` : '';
      const text = (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 30);
      return `<${el.tagName.toLowerCase()}${cls}>${text ? ` "${text}"` : ''}`;
    };
    const shown = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) return false;
      return (el as HTMLElement).checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) ?? true;
    };

    const over = Math.max(de.scrollWidth, document.body.scrollWidth) - vw;
    if (over > 1) {
      // The outermost elements that stick out past the right edge.
      const culprits: string[] = [];
      for (const el of document.body.querySelectorAll('*')) {
        if (culprits.length >= 3) break;
        const r = el.getBoundingClientRect();
        if (r.right <= vw + 1 || !shown(el)) continue;
        const parent = el.parentElement?.getBoundingClientRect();
        if (parent && parent.right > vw + 1) continue;
        culprits.push(`${describe(el)} right=${Math.round(r.right)}`);
      }
      out.push({ check: 'overflow', detail: `page is ${over}px wider than the ${vw}px viewport; ${culprits.join(', ') || 'no single culprit'}` });
    }

    for (const el of document.querySelectorAll('[data-must-see]')) {
      if (!shown(el)) continue;
      // The box and its content: text wider than its own box spills out without growing it.
      const own = el.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(el);
      const ink = range.getBoundingClientRect();
      const r =
        ink.width || ink.height
          ? new DOMRect(
              Math.min(own.left, ink.left),
              Math.min(own.top, ink.top),
              Math.max(own.right, ink.right) - Math.min(own.left, ink.left),
              Math.max(own.bottom, ink.bottom) - Math.min(own.top, ink.top),
            )
          : own;
      const box = `[${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)}]`;
      let problem = '';
      if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) {
        out.push({ check: 'must-see', detail: `${describe(el)} ${box} is outside the ${vw}x${vh} viewport` });
        continue;
      }
      // Spilling off its card: the nearest box (itself or an ancestor) that paints a background.
      // Text past the card edge can vanish into the page (dark ink on the dark page).
      for (let a: Element | null = el; a && a !== document.body; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.backgroundImage === 'none' && (cs.backgroundColor === 'transparent' || cs.backgroundColor === 'rgba(0, 0, 0, 0)')) continue;
        const ar = a.getBoundingClientRect();
        if (r.left < ar.left - 2 || r.right > ar.right + 2 || r.top < ar.top - 2 || r.bottom > ar.bottom + 2)
          problem = `spills off ${a === el ? 'its own box' : describe(a)} [${Math.round(ar.left)},${Math.round(ar.top)} ${Math.round(ar.width)}x${Math.round(ar.height)}]`;
        break;
      }
      if (problem) {
        out.push({ check: 'must-see', detail: `${describe(el)} ${box} ${problem}` });
        continue;
      }
      // Clipped by an ancestor that hides overflow.
      for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
        const ar = a.getBoundingClientRect();
        if (r.left < ar.left - 1 || r.right > ar.right + 1 || r.top < ar.top - 1 || r.bottom > ar.bottom + 1) {
          out.push({ check: 'must-see', detail: `${describe(el)} ${box} is clipped by ${describe(a)}` });
          break;
        }
      }
    }
    return out;
  });
}

// ---------- sync ----------

/** The entry in effect at time t (the last one at or before t). */
function hashAt(log: FpgLogEntry[], t: number): string | null {
  let h: string | null = null;
  for (const e of log) {
    if (e.at > t) break;
    h = e.hash;
  }
  return h;
}

/**
 * Lobby sync. The TV is never disturbed, so its log is the server's lobby history (lobby
 * messages are identical for every viewer). For every TV version i that landed in [from, to - SYNC_MS],
 * each other page must, SYNC_MS later, hold version i or a newer one.
 * A page that had not joined yet by then is not behind, it is not there: the party opens its phones
 * one after another (about 0.3 s each, so phone 8 of 20 joins ~2.7 s after the TV's first lobby),
 * and those windows are skipped. A slow join itself fails in Party.open (30 s) instead.
 */
export function lobbySyncProblems(
  tv: FpgState,
  others: Array<{ label: string; state: FpgState; skip: Array<{ from: number; to: number }> }>,
  from: number,
  to: number,
): Array<{ page: string; detail: string }> {
  const out: Array<{ page: string; detail: string }> = [];
  const log = tv.lobbyLog;
  for (const o of others) {
    const joinedAt = o.state.lobbyLog.find((e) => e.hash !== '')?.at ?? Infinity;
    for (let i = 0; i < log.length; i++) {
      const t = log[i].at;
      if (t < from || t + SYNC_MS > to) continue;
      if (joinedAt > t + SYNC_MS) continue;
      if (o.skip.some((w) => t + SYNC_MS >= w.from && t <= w.to)) continue;
      const h = hashAt(o.state.lobbyLog, t + SYNC_MS);
      let newest = -1;
      for (let j = 0; j < log.length && log[j].at <= t + SYNC_MS; j++) if (log[j].hash === h) newest = j;
      if (newest < i) {
        out.push({ page: o.label, detail: `still on lobby ${newest < 0 ? 'unknown to the TV' : `v${newest}`} ${SYNC_MS / 1000}s after the TV got v${i}` });
        break; // one report per page per window
      }
    }
  }
  return out;
}

// ---------- chaos ----------

export type ChaosMode = 'offline' | 'freeze' | 'halfopen';
export const CHAOS_MODES: ChaosMode[] = ['offline', 'freeze', 'halfopen'];
const CHAOS_HOLD_MS: Record<ChaosMode, number> = { offline: 10_000, freeze: 20_000, halfopen: 10_000 };
const CHAOS_WHAT: Record<ChaosMode, string> = {
  offline: 'context.setOffline for 10s',
  freeze: 'CDP Page.setWebLifecycleState frozen for 20s',
  halfopen: 'socket silently drops all frames from 10s on (network back after 10s, old socket stays dead)',
};

export interface ChaosResult {
  mode: ChaosMode;
  page: string;
  what: string;
  /** ms from resume until the phone held a lobby the server produced after the resume; null = never within the cap. */
  resyncMs: number | null;
  capMs: number;
}

/** Joins a throwaway player over a raw socket: a lobby change made strictly after `t`. */
async function pulse(api: string, code: string, name: string): Promise<WebSocket> {
  const ws = new WebSocket(`${api.replace(/^http/, 'ws')}/ws/${code}`);
  await new Promise<void>((ok, fail) => {
    ws.once('error', fail);
    ws.once('open', () => {
      ws.on('message', (d) => {
        const m = JSON.parse(String(d)) as { type: string };
        if (m.type === 'welcome') ok();
        if (m.type === 'error') fail(new Error(`pulse join refused: ${String(d)}`));
      });
      ws.send(JSON.stringify({ type: 'hello', code, name, role: 'player' }));
    });
  });
  return ws;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Runs the chaos modes at once, one phone each (phones 2, 3, 4...). During each outage the TV
 * moves the room on (skip in a game, a game pick in the lobby) so the phone really falls behind.
 *
 * "Match" after a resume: the phone's connection is open and its lobby is one the TV saw after a
 * pulse player joined (the pulse joins after the resume). Lobby and view travel on the same ordered
 * socket and a fresh socket gets both on hello, so a phone holding a post-pulse lobby also holds
 * the view the server had for it at that point: it has caught up with everything it missed.
 */
export async function runChaos(
  party: Party,
  api: string,
  modes: ChaosMode[],
  capMs: number,
  moveOn: () => Promise<void>,
): Promise<ChaosResult[]> {
  const t0 = Date.now();
  const sockets: WebSocket[] = [];
  const moves = [5_000, 15_000].map((ms) =>
    sleep(ms).then(() => moveOn().catch((e: unknown) => console.log(`  chaos: move-on failed: ${String(e)}`))),
  );
  const runs = modes.map(async (mode, k): Promise<ChaosResult> => {
    const phone = party.phones[k + 1];
    const quiet = { from: t0, to: Number.POSITIVE_INFINITY };
    phone.quiet.push(quiet);
    const cdp = mode === 'freeze' ? await phone.context.newCDPSession(phone.page) : null;
    if (mode === 'offline') await phone.context.setOffline(true);
    if (mode === 'freeze') await cdp!.send('Page.setWebLifecycleState', { state: 'frozen' });
    if (mode === 'halfopen') {
      if (!phone.canKillSockets) throw new Error(`${phone.label} has no routed socket for halfopen`);
      phone.killSockets();
    }
    await sleep(CHAOS_HOLD_MS[mode] - (Date.now() - t0));
    if (mode === 'offline') await phone.context.setOffline(false);
    if (mode === 'freeze') await cdp!.send('Page.setWebLifecycleState', { state: 'active' });
    const resumed = Date.now();

    const name = `P ${mode}`; // within MAX_NAME_LENGTH for every mode, or the server refuses the join
    const ws = await pulse(api, party.code, name);
    sockets.push(ws);
    // The TV versions that include the pulse player.
    let pulseAt = 0;
    while (!pulseAt && Date.now() - resumed < 10_000) {
      const lobby: Lobby | null = await party.tv.lobby();
      if (lobby?.players.some((p) => p.name === name)) pulseAt = Date.now();
      else await sleep(50);
    }
    let resyncMs: number | null = null;
    while (Date.now() - resumed < capMs) {
      const [tv, me] = await Promise.all([party.tv.state(), phone.state()]);
      const fresh = new Set(tv.lobbyLog.filter((e) => e.at >= pulseAt - 50).map((e) => e.hash));
      // The lobby after the pulse may already be the TV's current one, logged a moment before pulseAt.
      fresh.add(tv.lobbyHash);
      if (me.status === 'open' && fresh.has(me.lobbyHash)) {
        const lobby = await party.tv.lobby();
        if (lobby?.players.some((p) => p.name === name)) {
          const entry = me.lobbyLog.find((e) => e.at >= resumed && fresh.has(e.hash));
          resyncMs = Math.max(0, (entry?.at ?? Date.now()) - resumed);
          break;
        }
      }
      await sleep(100);
    }
    quiet.to = Date.now() + 2_000;
    await cdp?.detach().catch(() => undefined);
    return { mode, page: phone.label, what: CHAOS_WHAT[mode], resyncMs, capMs };
  });
  try {
    return await Promise.all(runs);
  } finally {
    await Promise.all(moves);
    for (const ws of sockets) ws.close();
  }
}
