// npm run sim / npm run sim:quick: the browser party simulator. Starts `wrangler dev` (shared
// lifecycle with smoke) and a Vite dev server in front of it, then plays rooms in headless
// Chromium: one TV page (screen mode, the host) plus N phone pages, each in its own context.
// Phones run their game's bot.act() (?autopilot=1&hold=1: each pauses on a new phase or `sub` step until
// it is captured); the TV skips once each phase is captured.
// At every new phase it resizes the TV and phone 1 through the viewports, checks the layout and
// takes screenshots; it checks console errors, the "hit a snag" boundary and lobby sync all along,
// and runs the chaos checks once. Output: sim-out/index.html + per-game contact sheets.
// Exits non-zero when any check fails.
//
// Env knobs:
//   SIM_GAMES=lobby,forgery   what to play: game ids and/or `lobby` (full: lobby + every game;
//                             quick: `lobby`, or the first id given)
//   SIM_PHONES=4              phones per room (raised to the game's minimum and to 1 + chaos phones)
//   SIM_CHAOS=offline,freeze,halfopen  chaos modes to run (full: all three; quick: none; `0` = none)
//   SIM_CHAOS_ONLY=1          only the chaos checks: no screenshots, one room, exits after chaos
//   SIM_CHAOS_GAME=comic-strip-club    where chaos runs (a game id, or `lobby`)
//   SIM_CHAOS_CAP_MS=60000    how long to wait for a chaos phone to catch up before calling it "never"
//   SIM_DWELL_MS=1200         autopilot play time in each phase before the TV skips
//   SIM_GAME_TIMEOUT_MS=150000
//   SIM_OUT=sim-out           output directory
//   SIM_HEADED=1              show the browsers
// Chaos modes: offline = context.setOffline 10 s; freeze = CDP Page.setWebLifecycleState frozen
// 20 s; halfopen = after 10 s the network is back but the phone's socket stays silently dead
// (frames dropped both ways, no close), like a Wi-Fi to cellular handoff.
import { shoot } from './shoot';
import { mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { serverGames } from '../../src/games/registry.server';
import { annotateError } from '../lib/annotate';
import { ROOT, wranglerLogTail } from '../lib/wrangler';
import { CHAOS_MODES, layoutProblems, lobbySyncProblems, runChaos, SYNC_MS, type ChaosMode, type ChaosResult, type Failure } from './checks';
import { Party, PHONE_HOME, PHONE_VIEWPORTS, TV_HOME, TV_VIEWPORTS, vpName, type SimPage, type Size } from './party';
import { contactSheet, writeIndex, type GameReport, type Shot } from './report';
import { startServers } from './servers';

const QUICK = process.argv.includes('--quick');
const CHAOS_ONLY = process.env.SIM_CHAOS_ONLY === '1';
const env = (k: string) => process.env[k]?.trim() || undefined;
const num = (k: string, d: number) => {
  const v = Number(env(k) ?? d);
  if (!Number.isFinite(v) || v < 0) throw new Error(`${k} must be a number`);
  return v;
};
const list = (k: string) => env(k)?.split(',').map((s) => s.trim()).filter(Boolean);

const ALL = ['lobby', ...Object.keys(serverGames)];
const CHAOS_GAME = env('SIM_CHAOS_GAME') ?? 'comic-strip-club';
let ITEMS = list('SIM_GAMES') ?? (CHAOS_ONLY ? [CHAOS_GAME] : QUICK ? ['lobby'] : ALL);
if (QUICK) ITEMS = ITEMS.slice(0, 1);
for (const id of ITEMS) if (!ALL.includes(id)) throw new Error(`SIM_GAMES: unknown "${id}" (have: ${ALL.join(', ')})`);
const chaosEnv = env('SIM_CHAOS');
const CHAOS: ChaosMode[] =
  chaosEnv === '0' ? [] : chaosEnv ? (list('SIM_CHAOS') as ChaosMode[]) : QUICK && !CHAOS_ONLY ? [] : [...CHAOS_MODES];
for (const m of CHAOS) if (!CHAOS_MODES.includes(m)) throw new Error(`SIM_CHAOS: unknown mode "${m}"`);
const CHAOS_IN = CHAOS.length ? (ITEMS.includes(CHAOS_GAME) ? CHAOS_GAME : ITEMS[0]) : null;
const PHONES = Math.max(num('SIM_PHONES', 4), 1 + CHAOS.length);
const DWELL_MS = num('SIM_DWELL_MS', 1200);
const GAME_TIMEOUT_MS = num('SIM_GAME_TIMEOUT_MS', 150_000);
const CHAOS_CAP_MS = num('SIM_CHAOS_CAP_MS', 60_000);
const OUT = resolve(ROOT, env('SIM_OUT') ?? 'sim-out');
/** Settle time after a phase change before checks and screenshots (chunk load, entry animations). */
const SETTLE_MS = 700;
/** Longest wait for the results page's entry animations (podium, winner, ranking) to finish. */
const RESULTS_SETTLE_CAP_MS = 8_000;
const WIDE_CODE_TRIES = 12;
/** After a resize, before checking and shooting. */
const RESIZE_MS = 200;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const slug = (s: string) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');

const failures: Failure[] = [];
const chaosResults: ChaosResult[] = [];

function fail(f: Failure): void {
  failures.push(f);
  const where = `${f.page}${f.phase ? ` @${f.phase}` : ''}${f.viewport ? ` ${f.viewport}` : ''}`;
  console.log(`  FAIL ${f.check} ${where}: ${f.detail}`);
  annotateError(`sim: ${f.game} ${f.check}`, `${where}: ${f.detail}${f.shot ? ` (screenshot ${f.shot})` : ''}`);
}

// ---------- capture ----------

/** Waits until every finite CSS animation on the page has finished (or `capMs` passes). */
async function animationsDone(page: SimPage['page'], capMs: number): Promise<void> {
  await page
    .evaluate(
      (cap) =>
        Promise.race([
          Promise.all(
            document
              .getAnimations()
              .filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
              .map((a) => a.finished.catch(() => undefined)),
          ),
          new Promise((r) => setTimeout(r, cap)),
        ]).then(() => undefined),
      capMs,
    )
    .catch(() => undefined);
}

/** Resizes one page through the viewports: layout checks and a screenshot at each. */
async function sweep(game: string, phase: string, page: SimPage, sizes: Size[], home: Size, rep: GameReport): Promise<void> {
  for (const size of sizes) {
    await page.page.setViewportSize(size);
    await sleep(RESIZE_MS);
    const problems = await layoutProblems(page.page);
    const file = join(game, `${page.kind}-${slug(phase)}-${vpName(size)}.png`);
    if (await shoot(page.page, join(OUT, file))) rep.shots.push({ device: page.kind, phase, viewport: vpName(size), file, bad: problems.length > 0 });
    for (const p of problems) fail({ game, check: p.check, page: page.label, phase, viewport: vpName(size), detail: p.detail, shot: file });
  }
  await page.page.setViewportSize(home);
}

/** Pauses the autopilot, lets the phase settle, checks every page and sweeps the TV and phone 1. */
async function capture(game: string, phase: string, party: Party, rep: GameReport, shots: boolean): Promise<void> {
  await party.autopilot(false);
  // The results podium rises over ~3.5 s (1st place last); let every page's rise land before shooting.
  if (phase.startsWith('results')) await Promise.all(party.pages.map((p) => animationsDone(p.page, RESULTS_SETTLE_CAP_MS)));
  await sleep(SETTLE_MS);
  const [tv, ...phones] = await Promise.all(party.pages.map((p) => p.state()));
  for (const [i, s] of phones.entries()) {
    const label = party.phones[i].label;
    if (s.status !== 'open') fail({ game, check: 'sync', page: label, phase, detail: `connection is ${s.status}` });
    else if (s.phase !== tv.phase || s.gameId !== tv.gameId)
      fail({ game, check: 'sync', page: label, phase, detail: `shows ${s.phase}/${s.gameId} but the TV shows ${tv.phase}/${tv.gameId}` });
    const lobby = await party.phones[i].lobby();
    const seated = !!s.meId && !!lobby?.inGame.includes(s.meId);
    if (tv.phase === 'playing' && seated && !s.viewHash) fail({ game, check: 'sync', page: label, phase, detail: 'seated but has no game view' });
  }
  if (tv.phase === 'playing' && !tv.viewHash) fail({ game, check: 'sync', page: 'tv', phase, detail: 'TV has no game view' });
  if (!rep.phases.includes(phase)) rep.phases.push(phase);
  if (shots) {
    await Promise.all([
      sweep(game, phase, party.tv, TV_VIEWPORTS, TV_HOME, rep),
      sweep(game, phase, party.phones[0], PHONE_VIEWPORTS, PHONE_HOME, rep),
      // The other phones stay at their own size: layout checks only.
      ...party.phones.slice(1).map(async (p) => {
        for (const pr of await layoutProblems(p.page)) fail({ game, check: pr.check, page: p.label, phase, viewport: vpName(PHONE_HOME), detail: pr.detail });
      }),
    ]);
  }
  await party.autopilot(true);
}

// ---------- one room ----------

async function phaseKey(party: Party): Promise<{ key: string; phase: string | null }> {
  const s = await party.tv.state();
  return { key: `${s.phase ?? '?'}${s.viewPhase ? `/${s.viewPhase}` : ''}${s.viewSub ? `/${s.viewSub}` : ''}`, phase: s.phase };
}

/**
 * Opens a few rooms and keeps the one whose code renders widest in the ticket's display font, so
 * the ticket is checked near its worst case rather than whatever code chance hands out (HGGG
 * spills where EQHQ fits). Spare rooms just expire.
 */
async function wideRoom(api: string, measure: Page): Promise<string> {
  const codes: string[] = [];
  for (let i = 0; i < WIDE_CODE_TRIES; i++) {
    const res = await fetch(`${api}/api/rooms`, { method: 'POST' });
    if (res.status !== 201) throw new Error(`POST /api/rooms -> ${res.status}`);
    codes.push(((await res.json()) as { code: string }).code);
  }
  const widths = await measure.evaluate(async (list) => {
    const el = document.createElement('span');
    el.className = 'ticket-code';
    el.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap';
    document.body.append(el);
    await document.fonts.load(`100px ${getComputedStyle(el).fontFamily}`, list.join(''));
    const out = list.map((c) => {
      el.textContent = c;
      return el.getBoundingClientRect().width;
    });
    el.remove();
    return out;
  }, codes);
  return codes[widths.indexOf(Math.max(...widths))];
}

async function playItem(browser: Browser, measure: Page, app: string, api: string, item: string): Promise<GameReport> {
  const t0 = Date.now();
  const rep: GameReport = { game: item, phases: [], shots: [], sheets: {}, seconds: 0 };
  mkdirSync(join(OUT, item), { recursive: true });
  const code = await wideRoom(api, measure);
  const chaosHere = CHAOS_IN === item ? CHAOS : [];
  const min = item === 'lobby' ? 1 : serverGames[item].manifest.minPlayers;
  const phones = Math.max(PHONES, min);
  // Phones 2.. take the chaos modes in order; the halfopen phone's sockets go through Playwright.
  const routed = new Set(chaosHere.flatMap((m, k) => (m === 'halfopen' ? [k + 2] : [])));
  const party = await Party.open(browser, app, code, phones, routed);
  const shots = !CHAOS_ONLY;
  console.log(`sim: ${item}: room ${code}, TV + ${phones} phones`);
  let chaosDone = false;
  const doChaos = async () => {
    chaosDone = true;
    console.log(`  chaos: ${chaosHere.join(', ')} on phones 2-${chaosHere.length + 1} (cap ${CHAOS_CAP_MS / 1000}s)`);
    const moveOn = async () => {
      const s = await party.tv.state();
      if (s.phase === 'playing') await party.host({ type: 'skip' });
      else if (s.phase === 'lobby') {
        const ids = Object.keys(serverGames);
        await party.host({ type: 'selectGame', gameId: ids[(ids.indexOf(s.gameId ?? '') + 1) % ids.length] });
      }
    };
    const results = await runChaos(party, api, chaosHere, CHAOS_CAP_MS, moveOn);
    for (const r of results) {
      chaosResults.push(r);
      const t = r.resyncMs === null ? `never (> ${r.capMs / 1000}s)` : `${(r.resyncMs / 1000).toFixed(2)}s`;
      console.log(`  chaos ${r.mode} (${r.page}): resynced in ${t}`);
      if (r.resyncMs === null || r.resyncMs > 3000)
        fail({ game: item, check: 'chaos', page: r.page, detail: `${r.mode} (${r.what}): back in sync after ${t}, limit 3s` });
    }
  };

  try {
    if (item === 'lobby') {
      await capture(item, 'lobby', party, rep, shots);
      if (chaosHere.length) await doChaos();
    } else {
      await party.host({ type: 'selectGame', gameId: item });
      await sleep(300);
      if (shots) await capture(item, 'lobby (game picked)', party, rep, shots);
      await party.host({ type: 'start' });
      const deadline = Date.now() + GAME_TIMEOUT_MS;
      const seen = new Set<string>();
      let last = '';
      let since = Date.now();
      while (true) {
        if (Date.now() > deadline) {
          fail({ game: item, check: 'flow', page: 'tv', detail: `game did not reach results in ${GAME_TIMEOUT_MS / 1000}s (stuck at ${last})` });
          break;
        }
        const { key, phase } = await phaseKey(party);
        if (phase === 'lobby') {
          await sleep(100);
          continue;
        }
        if (key !== last) {
          last = key;
          since = Date.now();
          if (!seen.has(key)) {
            seen.add(key);
            console.log(`  phase ${key}`);
            await capture(item, key, party, rep, shots);
            // The first curtain waits for Start, and the sim's rooms are dev rooms: it opens at once.
            if (phase === 'curtain') await party.host({ type: 'start' });
            since = Date.now(); // the bots get their full dwell after the captures, not what is left of it
          } else await party.autopilot(true); // phones pause themselves on each new step (hold=1)
          if (phase === 'results') break;
          if (phase === 'playing' && chaosHere.length && !chaosDone) {
            await doChaos();
            if (CHAOS_ONLY) break;
          }
          continue;
        }
        if (phase === 'playing' && Date.now() - since > DWELL_MS) {
          await party.autopilot(true);
          await party.host({ type: 'skip' });
          since = Date.now();
        }
        await sleep(150);
      }
    }

    // Sync over the whole room, and the errors every page collected.
    const states = await Promise.all(party.pages.map((p) => p.state()));
    const [tv, ...rest] = states;
    const others = rest.map((state, i) => ({ label: party.phones[i].label, state, skip: party.phones[i].quiet }));
    for (const p of lobbySyncProblems(tv, others, t0, Date.now())) fail({ game: item, check: 'sync', page: p.page, detail: p.detail });
    for (const [i, p] of party.pages.entries()) {
      for (const issue of p.reportable().slice(0, 5)) fail({ game: item, check: 'console', page: p.label, detail: issue.text.slice(0, 300) });
      if (states[i].snags) fail({ game: item, check: 'snag', page: p.label, detail: `the "hit a snag" boundary appeared ${states[i].snags} time(s)` });
    }
  } finally {
    await party.close();
  }
  rep.seconds = (Date.now() - t0) / 1000;
  if (shots) {
    for (const d of ['tv', 'phone'] as const) {
      const sheet = await contactSheet(browser, OUT, rep, d);
      if (sheet) rep.sheets[d] = sheet;
    }
  }
  console.log(`sim: ${item} done in ${rep.seconds.toFixed(1)}s, ${rep.phases.length} phases`);
  return rep;
}

// ---------- main ----------

async function main(): Promise<number> {
  const t0 = Date.now();
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT, { recursive: true });
  console.log(
    `sim: ${CHAOS_ONLY ? 'chaos only' : QUICK ? 'quick' : 'full'}: ${ITEMS.join(', ')}; ${PHONES}+ phones; chaos ${CHAOS.length ? `${CHAOS.join(',')} in ${CHAOS_IN}` : 'off'}`,
  );
  const servers = await startServers();
  let browser: Browser | null = null;
  const reports: GameReport[] = [];
  try {
    browser = await chromium.launch({ headless: env('SIM_HEADED') !== '1' });
    // A blank app page with the shell's fonts and styles, for measuring room codes.
    const measure = await browser.newPage();
    await measure.goto(servers.app);
    await measure.evaluate(() => document.fonts.ready.then(() => undefined));
    for (const item of ITEMS) {
      try {
        reports.push(await playItem(browser, measure, servers.app, servers.api, item));
      } catch (err) {
        fail({ game: item, check: 'flow', page: '-', detail: `sim error: ${err instanceof Error ? err.message : String(err)}` });
      }
    }
  } finally {
    await browser?.close().catch(() => undefined);
    await servers.stop();
  }
  const secs = (Date.now() - t0) / 1000;
  const meta = `${new Date().toISOString()} · ${ITEMS.join(', ')} · ${PHONES}+ phones · sync limit ${SYNC_MS / 1000}s · ${secs.toFixed(0)}s`;
  if (failures.some((f) => f.check === 'flow')) console.log(`--- wrangler log tail ---\n${wranglerLogTail()}`);
  const index = writeIndex(OUT, reports, failures, chaosResults, meta);
  console.log(`sim: report ${index}`);
  if (chaosResults.length)
    console.log(`sim: chaos ${chaosResults.map((c) => `${c.mode}=${c.resyncMs === null ? 'never' : `${(c.resyncMs / 1000).toFixed(2)}s`}`).join(' ')}`);
  console.log(failures.length ? `sim: ${failures.length} failure(s) in ${secs.toFixed(0)}s` : `sim: all checks passed in ${secs.toFixed(0)}s`);
  return failures.length ? 1 : 0;
}

main()
  .catch((err) => {
    console.error('sim: fatal:', err);
    annotateError('sim: fatal', err instanceof Error ? err.message : String(err));
    return 1;
  })
  .then((code) => process.exit(code));
