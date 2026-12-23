import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createHarness, findLeaks, recordViews, type TestClient } from '../src/core/testkit';
import { Room, CURTAIN_BACK_MS, CURTAIN_MS, START_EARLY_MS, LEAVE_GRACE_MS, SKIP_GRACE_MS, RECENT_DROP_MS, MAX_ASSETS_MSG_BYTES, MAX_PLAYERS, PLAYER_COLORS } from '../src/core/engine';
import type { AnyGame } from '../src/core/game';
import tapDuel, { type TapState } from '../src/games/_template/logic';
import { CODE_ALPHABET, generateCode, isValidCode, normalizeCode } from '../src/shared/roomCode';
import { CURTAIN_OPEN_MS, HB_REQUEST, HB_RESPONSE, MAX_MESSAGE_BYTES, MAX_NAME_LENGTH, ClientMsgSchema, type HostCmd } from '../src/shared/protocol';
import { planSeats, readyCount } from '../src/shared/seating';
import { serverGames } from '../src/games/registry.server';
import { inkOn } from '../src/client/kit/Avatar';
import { Rng } from '../src/core/rng';
import type { CustomPack, PackEntries, PackSlot } from '../src/shared/types';

const GAME = 'tap-duel';

/** Host-player room: host + `others` humans, template game selected. */
function hostPlayerRoom(others = 2) {
  const h = createHarness();
  const host = h.join('Host');
  const rest = Array.from({ length: others }, (_, i) => h.join(`P${i + 1}`));
  h.send(host, { type: 'host', cmd: { type: 'selectGame', gameId: GAME } });
  return { h, host, rest };
}

describe('room codes', () => {
  it('only uses the unambiguous alphabet', () => {
    expect(CODE_ALPHABET).not.toMatch(/[IOL]/);
    expect(CODE_ALPHABET).toHaveLength(23);
    const rng = new Rng(42);
    for (let i = 0; i < 2000; i++) {
      const code = generateCode(() => rng.next());
      expect(code).toMatch(/^[A-HJKMNP-Z]{4}$/);
      expect(isValidCode(code)).toBe(true);
    }
  });

  it('validates and normalizes', () => {
    expect(isValidCode('ABCI')).toBe(false);
    expect(isValidCode('ABCL')).toBe(false);
    expect(isValidCode('ABC0')).toBe(false);
    expect(isValidCode('abcd')).toBe(false);
    expect(isValidCode('ABCDE')).toBe(false);
    expect(normalizeCode(' ab-cd ')).toBe('ABCD');
  });

  it('rejects hello for a different room', () => {
    const h = createHarness({ code: 'ABCD' });
    const c = h.connect();
    h.send(c, { type: 'hello', code: 'WXYZ', name: 'X', role: 'player' });
    expect(c.last('error')?.code).toBe('wrong_room');
    expect(c.last('welcome')).toBeUndefined();
  });
});

describe('joining and reconnecting', () => {
  it('reconnect with token keeps the seat and the score', () => {
    const { h, host, rest } = hostPlayerRoom(1);
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    // Host taps whenever it can, so it scores.
    h.runUntil(() => {
      if ((host.view() as { phase?: string })?.phase === 'go') h.send(host, { type: 'action', payload: { type: 'tap' } });
      return h.lobby().phase === 'results';
    });
    const before = h.lobby().players.find((p) => p.id === host.id)!;
    expect(before.score).toBeGreaterThan(0);

    const token = host.welcome()!.token;
    host.disconnect();
    expect(h.lobby().players.find((p) => p.id === host.id)!.connected).toBe(false);

    const again = h.join('Someone Else', { token });
    expect(again.id).toBe(host.id);
    const after = h.lobby().players.find((p) => p.id === host.id)!;
    expect(after).toMatchObject({ name: 'Host', score: before.score, connected: true, isHost: true });
    expect(h.lobby().players).toHaveLength(2);
    expect(rest[0].id).not.toBe(host.id);
  });

  it('a reconnecting player gets the current game view', () => {
    const { h, host, rest } = hostPlayerRoom(1);
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    h.step();
    const token = rest[0].welcome()!.token;
    const seen = rest[0].view();
    expect(seen).not.toBeNull();
    rest[0].disconnect();
    const back = h.join('P1', { token });
    expect(back.id).toBe(rest[0].id);
    expect(back.view()).toEqual(seen);
  });

  it('caps the room at MAX_PLAYERS players plus one screen', () => {
    expect(MAX_PLAYERS).toBe(30);
    const h = createHarness();
    const screen = h.join('TV', { role: 'screen' });
    h.send(screen, { type: 'host', cmd: { type: 'addBots', count: MAX_PLAYERS } });
    expect(h.lobby().players).toHaveLength(MAX_PLAYERS);
    const late = h.join('Late');
    expect(late.last('error')?.code).toBe('room_full');
    const tv2 = h.join('TV2', { role: 'screen' });
    expect(tv2.last('error')?.code).toBe('screen_taken');
  });

  it('sanitizes and de-duplicates names', () => {
    const h = createHarness();
    const a = h.join('  Ann   Lee  ');
    const b = h.join('ann lee');
    const names = h.lobby().players.map((p) => p.name);
    expect(names).toEqual(['Ann Lee', 'ann lee 2']);
    expect(a.id).not.toBe(b.id);
  });

  it('caps nicknames at MAX_NAME_LENGTH (12) in protocol and deduplication', () => {
    expect(MAX_NAME_LENGTH).toBe(12);
    expect(ClientMsgSchema.safeParse({ type: 'hello', code: 'ABCD', name: 'Adamondiahman', role: 'player' }).success).toBe(false);
    expect(ClientMsgSchema.safeParse({ type: 'hello', code: 'ABCD', name: 'Adamondiahma', role: 'player' }).success).toBe(true);
    const h = createHarness();
    h.join('TwelveChars!');
    h.join('TwelveChars!');
    const names = h.lobby().players.map((p) => p.name);
    expect(names).toEqual(['TwelveChars!', 'TwelveChar 2']);
    for (const n of names) expect(n.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
  });
});

describe('host controls', () => {
  it('first player is host in host-player mode; others cannot use host commands', () => {
    const { h, host, rest } = hostPlayerRoom(2);
    expect(h.lobby().mode).toBe('hostPlayer');
    expect(h.lobby().host).toEqual({ kind: 'player', id: host.id });
    h.send(rest[0], { type: 'host', cmd: { type: 'start' } });
    expect(rest[0].last('error')?.code).toBe('not_host');
    expect(h.lobby().phase).toBe('lobby');
  });

  it('screen holds host controls in screen mode', () => {
    const h = createHarness();
    const tv = h.join('TV', { role: 'screen' });
    h.join('Remote'); // the first phone is the remote (see 'phone remote' below)
    const p = h.join('Pat');
    expect(h.lobby().mode).toBe('screen');
    expect(h.lobby().host).toEqual({ kind: 'screen' });
    h.send(p, { type: 'host', cmd: { type: 'selectGame', gameId: GAME } });
    expect(p.last('error')?.code).toBe('not_host');
    h.send(tv, { type: 'host', cmd: { type: 'selectGame', gameId: GAME } });
    expect(h.lobby().selectedGameId).toBe(GAME);
  });

  it('host passes to the next connected player after the grace period', () => {
    const { h, host, rest } = hostPlayerRoom(2);
    host.disconnect();
    expect(h.lobby().host).toEqual({ kind: 'player', id: host.id });
    h.clock.advance(LEAVE_GRACE_MS - 1);
    h.room.fireDueTimers();
    expect(h.lobby().host).toEqual({ kind: 'player', id: host.id });
    h.clock.advance(1);
    h.room.fireDueTimers();
    expect(h.lobby().host).toEqual({ kind: 'player', id: rest[0].id });
    // The player who made the room takes host controls back on return, also from an old snapshot.
    h.restart();
    h.join('Host', { token: host.welcome()!.token });
    expect(h.lobby().host).toEqual({ kind: 'player', id: host.id });
  });

  it('leaving on purpose gives the room up for good', () => {
    const { h, host, rest } = hostPlayerRoom(2);
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    const token = host.welcome()!.token;
    h.send(host, { type: 'leave' }); // mid-game: the seat is kept
    h.join('Host', { token });
    expect(h.lobby().host).toEqual({ kind: 'player', id: rest[0].id });
    const { ownerId: _o, ...old } = JSON.parse(JSON.stringify(h.room.snapshot()));
    expect(Room.restore(old, h.deps).getLobby().host).toEqual({ kind: 'player', id: rest[0].id });
  });

  it('host passes immediately when the host leaves, skipping disconnected players', () => {
    const { h, host, rest } = hostPlayerRoom(2);
    rest[0].disconnect();
    h.send(host, { type: 'leave' });
    expect(h.lobby().host).toEqual({ kind: 'player', id: rest[1].id });
    expect(h.lobby().players.find((p) => p.id === host.id)).toBeUndefined();
  });

  it('kick removes the seat and invalidates the token', () => {
    const { h, host, rest } = hostPlayerRoom(2);
    const victim = rest[1];
    const token = victim.welcome()!.token;
    h.send(host, { type: 'host', cmd: { type: 'kick', playerId: victim.id } });
    expect(victim.last('error')?.code).toBe('kicked');
    expect(victim.closed).toBe(true);
    expect(h.lobby().players.map((p) => p.id)).not.toContain(victim.id);
    const back = h.join('Sneaky', { token });
    expect(back.id).not.toBe(victim.id);
    // Host cannot kick themself.
    h.send(host, { type: 'host', cmd: { type: 'kick', playerId: host.id } });
    expect(host.last('error')?.code).toBe('bad_command');
  });

  it('kicking a player mid-game does not stall the game', () => {
    const { h, host, rest } = hostPlayerRoom(2);
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    h.step();
    h.send(host, { type: 'host', cmd: { type: 'kick', playerId: rest[0].id } });
    h.runUntil(() => h.lobby().phase === 'results');
  });

  it('start enforces min players and a selected game', () => {
    const h = createHarness();
    const host = h.join('Solo');
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    expect(host.last('error')?.code).toBe('bad_command');
    h.send(host, { type: 'host', cmd: { type: 'selectGame', gameId: 'nope' } });
    expect(host.last('error')?.code).toBe('bad_command');
    h.send(host, { type: 'host', cmd: { type: 'selectGame', gameId: GAME } });
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    expect(host.last('error')?.code).toBe('bad_command'); // 1 < minPlayers
    expect(h.lobby().phase).toBe('lobby');
  });

  /** A curtain room, as in production unless `dev`. */
  function curtainRoom(dev = false) {
    const shown = { ...tapDuel, manifest: { ...tapDuel.manifest, hidden: false } } as AnyGame;
    const h = createHarness({ curtain: true, dev, games: { [GAME]: shown } });
    const host = h.join('Host');
    const p1 = h.join('P1');
    h.send(host, { type: 'host', cmd: { type: 'selectGame', gameId: GAME } });
    const cmd = (c: HostCmd) => h.send(host, { type: 'host', cmd: c });
    const wait = (ms: number) => {
      h.clock.advance(ms);
      h.room.fireDueTimers();
    };
    cmd({ type: 'start' });
    return { h, host, p1, cmd, wait };
  }

  it('the first curtain waits for Start, which cannot open it early', () => {
    const { h, host, cmd, wait } = curtainRoom();
    const until = h.clock.now() + CURTAIN_MS;
    expect(h.lobby().curtain).toEqual({ gameId: GAME, until, first: true, opensAt: null });
    expect(h.room.nextAlarmAt()).toBeNull();
    // Locked while it is down, and Skip no longer touches it.
    cmd({ type: 'selectGame', gameId: null });
    expect(host.last('error')?.code).toBe('bad_command');
    const errors = host.all('error').length;
    cmd({ type: 'skip' });
    wait(CURTAIN_MS - CURTAIN_OPEN_MS - START_EARLY_MS - 1);
    cmd({ type: 'start' });
    expect(h.lobby().curtain!.opensAt).toBeNull();
    wait(1);
    cmd({ type: 'start' });
    cmd({ type: 'start' }); // repeated: ignored
    expect(h.lobby().curtain!.opensAt).toBe(until);
    expect(host.all('error')).toHaveLength(errors);
    // Taken early, the game still begins no sooner than `until`.
    wait(CURTAIN_OPEN_MS + START_EARLY_MS - 1);
    expect(h.lobby().phase).toBe('curtain');
    wait(1);
    expect(h.lobby().phase).toBe('playing');
    expect(h.lobby().curtain).toBeNull();
  });

  it('a late Start opens after the parting; a replay opens on its own', () => {
    const { h, cmd, wait } = curtainRoom();
    wait(60_000);
    cmd({ type: 'start' });
    expect(h.lobby().curtain!.opensAt).toBe(h.clock.now() + CURTAIN_OPEN_MS);
    wait(CURTAIN_OPEN_MS);
    expect(h.lobby().phase).toBe('playing');
    cmd({ type: 'returnToLobby' });
    cmd({ type: 'start' });
    const at = h.clock.now() + CURTAIN_BACK_MS;
    expect(h.lobby().curtain).toEqual({ gameId: GAME, until: at, first: false, opensAt: at });
    wait(CURTAIN_BACK_MS - 100);
    cmd({ type: 'start' }); // nothing to open
    expect(h.lobby().curtain!.opensAt).toBe(at);
    wait(100);
    expect(h.lobby().phase).toBe('playing');
  });

  it('only a script\'s start-now opens a curtain at once, and only in a dev room', () => {
    const prod = curtainRoom();
    prod.cmd({ type: 'start', now: true });
    expect(prod.h.lobby().curtain!.opensAt).toBeNull();
    const { h, cmd } = curtainRoom(true);
    cmd({ type: 'start' }); // a double tap on Start behaves as in production
    cmd({ type: 'start' });
    expect(h.lobby().curtain!.opensAt).toBeNull();
    cmd({ type: 'start', now: true });
    expect(h.lobby().phase).toBe('playing');
  });

  it('a curtain that rises on too few players goes back to the lobby', () => {
    const { h, p1, cmd, wait } = curtainRoom();
    h.send(p1, { type: 'leave' });
    wait(CURTAIN_MS);
    cmd({ type: 'start' });
    wait(CURTAIN_OPEN_MS);
    expect(h.lobby().phase).toBe('lobby');
    expect(h.lobby().curtain).toBeNull();
  });

  it('the host can clear the picked game in the lobby', () => {
    const h = createHarness();
    const host = h.join('Solo');
    h.send(host, { type: 'host', cmd: { type: 'selectGame', gameId: GAME } });
    expect(h.lobby().selectedGameId).toBe(GAME);
    h.send(host, { type: 'host', cmd: { type: 'selectGame', gameId: null } });
    expect(h.lobby().selectedGameId).toBeNull();
    expect(h.lobby().settings).toBeNull();
  });

  it('return to lobby ends the game, clears views and timers', () => {
    const { h, host, rest } = hostPlayerRoom(2);
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    expect(h.lobby().phase).toBe('playing');
    expect(rest[0].view()).not.toBeNull();
    h.send(host, { type: 'host', cmd: { type: 'returnToLobby' } });
    expect(h.lobby().phase).toBe('lobby');
    expect(h.lobby().currentGameId).toBeNull();
    expect(rest[0].view()).toBeNull();
    expect(h.room.nextAlarmAt()).toBeNull();
    // Can start again.
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    expect(h.lobby().phase).toBe('playing');
  });

  it('skip fires the next game timer early', () => {
    const { h, host } = hostPlayerRoom(2);
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    expect((host.view() as { phase: string }).phase).toBe('wait');
    h.send(host, { type: 'host', cmd: { type: 'skip' } });
    expect((host.view() as { phase: string }).phase).toBe('go');
  });

  it('bots are dev-only', () => {
    const h = createHarness({ dev: false });
    const host = h.join('Host');
    h.send(host, { type: 'host', cmd: { type: 'addBots', count: 2 } });
    expect(host.last('error')?.code).toBe('bad_command');
    expect(h.lobby().players).toHaveLength(1);
    expect(h.lobby().games.some((g) => g.id === GAME)).toBe(false); // hidden game
  });
});

interface Desk {
  round: number;
  drafts: Record<string, string>;
  submitted: Record<string, string>;
}
/** A writing round of 60 s that never ends the game: time running out submits the drafts and opens the next round. */
const desk: AnyGame = {
  ...tapDuel,
  actionSchema: z.object({ text: z.string(), done: z.boolean().optional() }),
  setup: (ctx): Desk => {
    ctx.setTimer('write', 60_000);
    return { round: 1, drafts: {}, submitted: {} };
  },
  onAction: (s: Desk, ctx, id, a: { text: string; done?: boolean }) => {
    s.drafts[id] = a.text;
    if (!a.done) return;
    s.round++;
    ctx.setTimer('write', 60_000);
  },
  onTimer: (s: Desk, ctx) => {
    Object.assign(s.submitted, s.drafts);
    s.round++;
    ctx.setTimer('write', 60_000);
  },
  onPlayerLeave: undefined,
  view: (s: Desk) => ({ round: s.round }),
  result: () => null,
};

describe('pause', () => {
  const host = (h: ReturnType<typeof createHarness>, c: TestClient, cmd: HostCmd) => h.send(c, { type: 'host', cmd });
  const wait = (h: ReturnType<typeof createHarness>, ms: number) => {
    h.clock.advance(ms);
    h.room.fireDueTimers();
  };
  const state = (h: ReturnType<typeof createHarness>) => h.room.snapshot().game!.state as TapState;

  it('freezes game timers and deadlines, survives sleep, and resumes with the same time left', () => {
    const { h, host: boss, rest } = hostPlayerRoom(1);
    host(h, boss, { type: 'start' });
    h.step(); // the signal: a 5 s deadline is running
    const due = h.room.nextAlarmAt()!;
    const left = due - h.clock.now();
    const view = rest[0].view();
    host(h, boss, { type: 'pause' });
    host(h, boss, { type: 'pause' }); // repeated: ignored
    expect(h.lobby().pause).toEqual({ since: h.clock.now(), total: 0 });
    expect(h.room.nextAlarmAt()).toBeNull(); // else the Durable Object alarm would refire forever
    h.restart();
    wait(h, 60_000);
    host(h, boss, { type: 'skip' });
    expect(rest[0].view()).toEqual(view);
    host(h, boss, { type: 'resume' });
    expect(h.lobby().pause).toEqual({ since: null, total: 60_000 });
    expect(h.room.nextAlarmAt()! - h.clock.now()).toBe(left);
    wait(h, left - 1);
    expect(state(h).phase).toBe('go');
    wait(h, 1);
    expect(state(h).phase).toBe('reveal');
  });

  it('accepts an action already in flight at the frozen time, and returning to the lobby clears it', () => {
    const { h, host: boss, rest } = hostPlayerRoom(1);
    host(h, boss, { type: 'start' });
    h.step();
    host(h, boss, { type: 'pause' });
    wait(h, 60_000);
    h.send(rest[0], { type: 'action', payload: { type: 'tap' } });
    expect(state(h)).toMatchObject({ phase: 'reveal', winner: rest[0].id });
    expect(h.room.nextAlarmAt()).toBeNull(); // the next phase waits too
    host(h, boss, { type: 'returnToLobby' });
    expect(h.lobby().pause).toEqual({ since: null, total: 0 });
  });

  it('a grace that runs out during a pause passes the host but tells the game only after resume', () => {
    const h = createHarness({ games: { [GAME]: desk } });
    const [boss, next, stays, goes] = ['Host', 'Next', 'Stays', 'Goes'].map((n) => h.join(n));
    host(h, boss, { type: 'selectGame', gameId: GAME });
    host(h, boss, { type: 'start' });
    const left = () => h.room.snapshot().game!.left;
    host(h, boss, { type: 'pause' });
    boss.disconnect();
    wait(h, LEAVE_GRACE_MS);
    expect(h.lobby().host).toEqual({ kind: 'player', id: next.id }); // someone here can resume
    expect(left()).toEqual([]);
    host(h, next, { type: 'kick', playerId: goes.id }); // on purpose: told at once
    expect(left()).toEqual([goes.id]);
    expect(stays.id).not.toBe(goes.id);
    host(h, next, { type: 'resume' });
    wait(h, LEAVE_GRACE_MS - 1);
    expect(left()).toEqual([goes.id]);
    wait(h, 1);
    expect(left()).toEqual([goes.id, boss.id]);
  });
});

describe('skip from a device', () => {
  function room() {
    const h = createHarness({ games: { [GAME]: desk } });
    const tv = h.join('TV', { role: 'screen' });
    const remote = h.join('Remote');
    const p = h.join('P1');
    h.send(tv, { type: 'host', cmd: { type: 'selectGame', gameId: GAME } });
    h.send(tv, { type: 'host', cmd: { type: 'start' } });
    const state = () => h.room.snapshot().game!.state as Desk;
    const skip = (c: TestClient, step = c.last('view')!.step!) => h.send(c, { type: 'host', cmd: { type: 'skip', step } });
    const wait = (ms: number) => {
      h.clock.advance(ms);
      h.room.fireDueTimers();
    };
    return { h, tv, remote, p, state, skip, wait };
  }

  it('a drafted text survives, and the phase ends once however many times Skip is pressed', () => {
    const { h, tv, remote, p, state, skip, wait } = room();
    const step = tv.last('view')!.step!;
    skip(tv, step);
    skip(remote, step); // at the same moment on the other device
    expect([tv, remote, p].map((c) => c.all('flush').length)).toEqual([0, 1, 1]); // phones: send what you typed
    h.send(p, { type: 'action', payload: { text: 'half a sent' } });
    wait(SKIP_GRACE_MS - 1);
    skip(remote, step);
    expect(state().round).toBe(1);
    wait(1);
    expect(state()).toMatchObject({ round: 2, submitted: { [p.id]: 'half a sent' } });
    skip(remote, step); // pressed on a screen that had not caught up
    wait(SKIP_GRACE_MS);
    expect(state().round).toBe(2);
    expect(tv.last('error')).toBeUndefined();
    expect(remote.last('error')).toBeUndefined();
  });

  it('a phase that ends by itself during the grace is not skipped again; a pause holds the grace', () => {
    const { h, tv, p, state, skip, wait } = room();
    skip(tv);
    h.send(p, { type: 'action', payload: { text: 'sent', done: true } });
    wait(SKIP_GRACE_MS);
    expect(state().round).toBe(2);
    skip(tv);
    h.send(tv, { type: 'host', cmd: { type: 'pause' } });
    wait(60_000);
    expect(state().round).toBe(2);
    h.send(tv, { type: 'host', cmd: { type: 'resume' } });
    wait(SKIP_GRACE_MS);
    expect(state().round).toBe(3);
  });

  it('Skip pressed just as the time runs out advances one phase', () => {
    const { h, tv, state, skip } = room();
    const step = tv.last('view')!.step!;
    h.clock.advance(60_000);
    skip(tv, step);
    h.room.fireDueTimers();
    skip(tv, step);
    h.clock.advance(SKIP_GRACE_MS);
    h.room.fireDueTimers();
    expect(state().round).toBe(2);
  });
});

describe('phone remote (screen mode)', () => {
  /** TV first, then a bot, then humans: the first human (not the bot) holds the remote. */
  function tvRoom(humans = 2) {
    const h = createHarness();
    const tv = h.join('TV', { role: 'screen' });
    h.send(tv, { type: 'host', cmd: { type: 'addBots', count: 1 } });
    const ps = Array.from({ length: humans }, (_, i) => h.join(`P${i + 1}`));
    return { h, tv, ps };
  }

  it('the first human to join becomes the remote, never a bot; none in host-player mode', () => {
    const { h, ps } = tvRoom();
    expect(h.lobby().remoteId).toBe(ps[0].id);
    expect(h.lobby().host).toEqual({ kind: 'screen' }); // the TV keeps its own controls
    expect(hostPlayerRoom().h.lobby().remoteId).toBeNull();
  });

  it('the remote can run host commands; other players cannot', () => {
    const { h, tv, ps } = tvRoom();
    h.send(ps[0], { type: 'host', cmd: { type: 'selectGame', gameId: GAME } });
    expect(h.lobby().selectedGameId).toBe(GAME);
    h.send(ps[1], { type: 'host', cmd: { type: 'start' } });
    expect(ps[1].last('error')?.code).toBe('not_host');
    h.send(tv, { type: 'host', cmd: { type: 'start' } });
    expect(h.lobby().phase).toBe('playing');
  });

  it('passes on when the remote leaves, is kicked or is gone past the grace (not while away in grace)', () => {
    const { h, tv, ps } = tvRoom(3);
    h.send(ps[0], { type: 'leave' });
    expect(h.lobby().remoteId).toBe(ps[1].id);
    h.send(tv, { type: 'host', cmd: { type: 'kick', playerId: ps[1].id } });
    expect(h.lobby().remoteId).toBe(ps[2].id);
    ps[2].disconnect();
    expect(h.lobby().remoteId).toBe(ps[2].id); // away inside the grace: keeps it, like the host-player
    h.clock.advance(LEAVE_GRACE_MS);
    h.room.fireDueTimers();
    expect(h.lobby().remoteId).toBeNull(); // no eligible human left
    const late = h.join('Late');
    expect(h.lobby().remoteId).toBe(late.id);
  });

  it('setRemote: the TV or the remote hands it to a human; others and bots are refused', () => {
    const { h, tv, ps } = tvRoom();
    const bot = h.lobby().players.find((p) => p.isBot)!;
    h.send(tv, { type: 'host', cmd: { type: 'setRemote', playerId: ps[1].id } });
    expect(h.lobby().remoteId).toBe(ps[1].id);
    h.send(ps[0], { type: 'host', cmd: { type: 'setRemote', playerId: ps[0].id } });
    expect(ps[0].last('error')?.code).toBe('not_host');
    h.send(ps[1], { type: 'host', cmd: { type: 'setRemote', playerId: ps[0].id } });
    expect(h.lobby().remoteId).toBe(ps[0].id);
    h.send(ps[0], { type: 'host', cmd: { type: 'setRemote', playerId: bot.id } });
    expect(ps[0].last('error')?.code).toBe('bad_command');
    expect(h.lobby().remoteId).toBe(ps[0].id);
  });

  it('an old snapshot without remoteId restores with no remote', () => {
    const { h } = tvRoom();
    const { remoteId: _r, ...old } = JSON.parse(JSON.stringify(h.room.snapshot()));
    const room = Room.restore(old, h.deps);
    expect(room.getLobby().remoteId).toBeNull();
    expect(room.snapshot().remoteId).toBeNull();
  });
});

describe('input validation', () => {
  it('rejects bad input with errors and never throws', () => {
    const h = createHarness();
    const c = h.connect();
    const bad: unknown[] = [
      'not json',
      '{"type":"nope"}',
      'x'.repeat(MAX_MESSAGE_BYTES + 1),
      42,
      null,
      undefined,
      { type: 'action', payload: { type: 'tap' } }, // before hello
      { type: 'hello', code: h.code, name: '', role: 'player' },
      { type: 'hello', code: h.code, name: 'x'.repeat(100), role: 'player' },
      { type: 'hello', code: h.code, name: 'Ok', role: 'god' },
      { type: 'hello', code: h.code, name: 'Ok', role: 'player', token: 'x'.repeat(500) },
      '{"__proto__":{"polluted":true}}',
    ];
    for (const m of bad) expect(() => h.room.handleMessage(c.connId, m)).not.toThrow();
    expect(c.all('error')).toHaveLength(bad.length);
    expect(c.last('welcome')).toBeUndefined();
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('invalid actions are rejected and leave the game untouched', () => {
    const { h, host, rest } = hostPlayerRoom(1);
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    const snap = JSON.stringify(h.room.snapshot().game);
    const viewsBefore = rest[0].all('view').length;
    for (const payload of [{ type: 'explode' }, 'tap', null, { type: 'tap', extra: 'x'.repeat(10) }]) {
      h.send(rest[0], { type: 'action', payload });
    }
    expect(rest[0].all('error').length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(h.room.snapshot().game)).toBe(snap);
    expect(rest[0].all('view').length).toBe(viewsBefore);
  });

  it('every view names the game of the lobby sent just before it, across a game switch', () => {
    // Clients only render a view whose gameId matches lobby.currentGameId; a wrong or stale id
    // would leave a phone on the loader with no error anywhere.
    const echo = { ...tapDuel, manifest: { ...tapDuel.manifest, id: 'tap-echo' } } as AnyGame;
    const h = createHarness({ games: { [GAME]: tapDuel as AnyGame, 'tap-echo': echo } });
    const host = h.join('Host');
    const p = h.join('P1');
    const tv = h.join('TV', { role: 'screen' });
    h.send(host, { type: 'host', cmd: { type: 'selectGame', gameId: GAME } });
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    h.runUntil(() => h.lobby().phase === 'results');
    // Straight from results into the other game: no lobby (null view) in between.
    h.send(host, { type: 'host', cmd: { type: 'selectGame', gameId: 'tap-echo' } });
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    expect(h.lobby().currentGameId).toBe('tap-echo');
    for (const c of [host, p, tv]) {
      let current: string | null = null;
      for (const m of c.messages) {
        if (m.type === 'room') current = m.lobby.currentGameId;
        if (m.type === 'view') expect(m.gameId).toBe(current);
      }
      expect(c.last('view')?.gameId).toBe('tap-echo');
    }
  });

  it('answers ping and only re-sends views that changed', () => {
    const { h, host } = hostPlayerRoom(1);
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    const n = host.all('view').length;
    h.send(host, { type: 'ping', c: 123 });
    expect(host.last('pong')).toMatchObject({ c: 123, s: h.clock.now() });
    expect(host.all('view').length).toBe(n);
  });

  it('answers the exact hb string the edge auto-response matches, byte for byte', () => {
    // RoomDO's setWebSocketAutoResponse compares raw strings: drift here breaks production only.
    expect(HB_REQUEST).toBe(JSON.stringify({ type: 'hb' }));
    expect(HB_RESPONSE).toBe(JSON.stringify({ type: 'hbAck' }));
    const { h, host } = hostPlayerRoom(1);
    h.room.handleMessage(host.connId, HB_REQUEST);
    expect(host.last('hbAck')).toEqual(JSON.parse(HB_RESPONSE));
  });
});

describe('assets', () => {
  it('stores content-addressed assets and serves them on request', () => {
    const h = createHarness();
    const host = h.join('Host');
    const id1 = h.room.putAsset({ strokes: [[1, 2, 3]] });
    const id2 = h.room.putAsset({ strokes: [[1, 2, 3]] });
    expect(id1).toBe(id2);
    expect(h.room.drainNewAssets()).toEqual([[id1, { strokes: [[1, 2, 3]] }]]);
    expect(h.room.drainNewAssets()).toEqual([]);
    h.send(host, { type: 'assetReq', ids: [id1, 'missing'] });
    expect(host.last('assets')?.items).toEqual({ [id1]: { strokes: [[1, 2, 3]] } });
  });
});

describe('snapshot / restore', () => {
  it('round-trips mid-game state and timers, then plays on identically', () => {
    const a = createHarness({ seed: 5 });
    const tv = a.join('TV', { role: 'screen' });
    a.send(tv, { type: 'host', cmd: { type: 'addBots', count: 4 } });
    a.send(tv, { type: 'host', cmd: { type: 'selectGame', gameId: GAME } });
    a.send(tv, { type: 'host', cmd: { type: 'start' } });
    for (let i = 0; i < 6; i++) a.step();

    const snap = JSON.parse(JSON.stringify(a.room.snapshot()));
    const b = createHarness({ seed: 999, now: a.clock.now() });
    b.room = Room.restore(snap, b.deps);
    expect(b.room.snapshot()).toEqual(a.room.snapshot());
    expect(b.room.nextAlarmAt()).toBe(a.room.nextAlarmAt());

    a.runUntil(() => a.room.getLobby().phase === 'results');
    b.runUntil(() => b.room.getLobby().phase === 'results');
    expect(b.room.getLobby().lastResult).toEqual(a.room.getLobby().lastResult);
  });

  it('re-attached connections keep their identity after restore', () => {
    const { h, host } = hostPlayerRoom(1);
    h.restart();
    h.send(host, { type: 'ping', c: 1 });
    expect(host.last('pong')).toBeDefined();
    expect(h.room.identity(host.connId)).toEqual({ kind: 'player', id: host.id });
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    expect(h.lobby().phase).toBe('playing');
  });

  it('bumps the version on state changes but not on pings', () => {
    const { h, host } = hostPlayerRoom(1);
    const v = h.room.version;
    h.send(host, { type: 'ping', c: 1 });
    expect(h.room.version).toBe(v);
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    expect(h.room.version).toBeGreaterThan(v);
  });
});

describe('review fixes (U4)', () => {
  it('a seat whose socket died during eviction still times out after restore', () => {
    const { h, host, rest } = hostPlayerRoom(2);
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    // Eviction: the socket is gone but no close event ever reached the room.
    host.closed = true;
    h.restart();
    h.clock.advance(LEAVE_GRACE_MS);
    h.room.fireDueTimers();
    expect(h.lobby().host).toEqual({ kind: 'player', id: rest[0].id });
    h.runUntil(() => h.lobby().phase === 'results');
  });

  it('a game whose setup throws goes back to the lobby instead of a dead game', () => {
    const broken = { ...tapDuel, setup: () => { throw new Error('boom'); } } as AnyGame;
    const h = createHarness({ games: { [GAME]: broken }, strict: false });
    const host = h.join('Host');
    h.join('P1');
    h.send(host, { type: 'host', cmd: { type: 'selectGame', gameId: GAME } });
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    expect(host.last('error')?.code).toBe('bad_command');
    expect(h.lobby().phase).toBe('lobby');
    expect(h.lobby().currentGameId).toBeNull();
  });

  it('a view that cannot be serialized does not throw out of the engine', () => {
    const bad = { ...tapDuel, view: () => ({ n: BigInt(1) }) } as AnyGame;
    const h = createHarness({ games: { [GAME]: bad }, strict: false });
    const host = h.join('Host');
    h.join('P1');
    h.send(host, { type: 'host', cmd: { type: 'selectGame', gameId: GAME } });
    expect(() => h.send(host, { type: 'host', cmd: { type: 'start' } })).not.toThrow();
    expect(host.view()).toBeNull();
  });

  it('asset replies are split under the per-message cap and always answered', () => {
    const h = createHarness();
    const c = h.join('Host');
    const big = 'x'.repeat(100_000);
    const ids = [1, 2, 3, 4, 5].map((i) => h.room.putAsset({ i, big }));
    h.send(c, { type: 'assetReq', ids });
    const msgs = c.all('assets');
    expect(msgs.length).toBeGreaterThan(1);
    for (const m of msgs) expect(JSON.stringify(m).length).toBeLessThan(MAX_ASSETS_MSG_BYTES + 120_000);
    expect(msgs.flatMap((m) => Object.keys(m.items)).sort()).toEqual([...ids].sort());
    h.send(c, { type: 'assetReq', ids: ['missing'] });
    expect(c.last('assets')?.items).toEqual({});
  });

  it('a player who left cannot act until they return', () => {
    const { h, host, rest } = hostPlayerRoom(2);
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    rest[0].disconnect();
    h.clock.advance(LEAVE_GRACE_MS);
    h.room.fireDueTimers();
    expect(h.room.runAction(rest[0].id, { type: 'tap' })).toMatch(/not in a running game/);
  });
});

describe('testkit leak helpers', () => {
  it('recordViews captures every viewer at every phase, findLeaks flags secrets', () => {
    const { records, report } = recordViews<TapState>(tapDuel, { players: 3, seed: 1, screen: true });
    const keys = new Set(records.map((r) => r.viewerKey));
    expect(keys).toEqual(new Set([...report.playerIds, 'screen']));
    const phases = new Set(records.map((r) => (r.view as { phase: string }).phase));
    expect(phases).toEqual(new Set(['wait', 'go', 'reveal', 'done']));
    // Nothing secret in Tap Duel: a lockout is only shown to the locked-out player.
    expect(findLeaks(records, () => ({ exact: ['p999'], text: ['token-'] }))).toEqual([]);
    // The helper does find a planted "secret".
    const p1 = report.playerIds[0];
    expect(findLeaks(records, (r) => (r.viewerKey === 'screen' ? { exact: [p1], text: ['REVEAL'] } : null)).length).toBeGreaterThan(0);
  });
});

describe('game settings', () => {
  const fieldOf = (key: string) => tapDuel.settingsFields!.find((f) => f.key === key)!;

  it('the lobby lists the selected game\'s fields and values, defaults first', () => {
    const { h } = hostPlayerRoom(1);
    const s = h.lobby().settings!;
    expect(s.gameId).toBe(GAME);
    expect(s.fields.map((f) => f.key)).toEqual(['rounds']);
    expect(s.values).toEqual({ rounds: 3 });
  });

  it('setSetting is host-only, validated and clamped to the field', () => {
    const { h, host, rest } = hostPlayerRoom(1);
    h.send(rest[0], { type: 'host', cmd: { type: 'setSetting', key: 'rounds', value: 5 } });
    expect(rest[0].last('error')?.code).toBe('not_host');
    h.send(host, { type: 'host', cmd: { type: 'setSetting', key: 'nope', value: 5 } });
    expect(host.last('error')?.code).toBe('bad_command');
    h.send(host, { type: 'host', cmd: { type: 'setSetting', key: 'rounds', value: 99 } });
    expect(h.lobby().settings!.values.rounds).toBe(fieldOf('rounds').max);
    h.send(host, { type: 'host', cmd: { type: 'setSetting', key: 'rounds', value: 2.4 } });
    expect(h.lobby().settings!.values.rounds).toBe(2);
  });

  it('the game starts with the host\'s picks, and the picks survive a restore and a new game', () => {
    const { h, host } = hostPlayerRoom(1);
    h.send(host, { type: 'host', cmd: { type: 'setSetting', key: 'rounds', value: 5 } });
    h.restart();
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    expect((h.room.snapshot().game!.state as TapState).rounds).toBe(5);
    h.send(host, { type: 'host', cmd: { type: 'setSetting', key: 'rounds', value: 1 } });
    expect(host.last('error')?.code).toBe('bad_command'); // not while a game is running
    h.send(host, { type: 'host', cmd: { type: 'returnToLobby' } });
    expect(h.lobby().settings!.values.rounds).toBe(5);
  });

  it('choice settings (options) default to 0, clamp to option indices, and reach setup', () => {
    const { h, host } = hostPlayerRoom(2);
    h.send(host, { type: 'host', cmd: { type: 'selectGame', gameId: 'second-witness' } });
    const field = h.lobby().settings!.fields.find((f) => f.key === 'set')!;
    expect(field.options).toEqual(['General', 'Utah', 'Fantasy', 'Brandon Sanderson', 'Christmas']);
    expect(h.lobby().settings!.values.set).toBe(0);
    h.send(host, { type: 'host', cmd: { type: 'setSetting', key: 'set', value: 99 } });
    expect(h.lobby().settings!.values.set).toBe(4);
    h.send(host, { type: 'host', cmd: { type: 'setSetting', key: 'set', value: 2 } });
    expect(h.lobby().settings!.values.set).toBe(2);
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    expect((h.room.snapshot().game!.state as { setId: string }).setId).toBe('fantasy');
  });
});


describe('custom packs', () => {
  const slots: PackSlot[] = [{ key: 'words', label: 'Words', minEntries: 2, maxEntries: 4, itemsPerEntry: { min: 1, max: 1 }, maxItemLength: 10 }];
  const seen: Array<PackEntries | null> = [];
  const packGame: AnyGame = {
    ...tapDuel,
    packSlots: slots,
    setup: (ctx, players, settings, pack) => {
      seen.push(pack ?? null);
      return tapDuel.setup(ctx, players, settings, pack);
    },
  };
  const pack = (over: Partial<CustomPack> = {}): CustomPack => ({ v: 1, gameId: GAME, name: 'Mine', slots: { words: [['one'], ['two'], ['three']] }, ...over });
  const room = () => {
    const h = createHarness({ games: { [GAME]: packGame } });
    const host = h.join('Host');
    h.send(host, { type: 'host', cmd: { type: 'selectGame', gameId: GAME } });
    return { h, host, rest: [h.join('P1')] };
  };
  const set = (h: ReturnType<typeof room>['h'], who: TestClient, p: unknown) => h.send(who, { type: 'host', cmd: { type: 'setPack', gameId: GAME, pack: p } });

  it('the lobby carries the slots and only a summary of the pack', () => {
    const { h, host } = room();
    expect(h.lobby().pack).toEqual({ gameId: GAME, slots, active: null });
    set(h, host, pack());
    expect(h.lobby().pack!.active).toEqual({ name: 'Mine', counts: { words: 3 } });
    expect(JSON.stringify(h.lobby())).not.toContain('three');
    expect(createHarness().lobby().pack).toBeNull(); // no game picked
  });

  it('is host-only, checked against the game\'s slots, and refused while a game runs', () => {
    const { h, host, rest } = room();
    set(h, rest[0], pack());
    expect(rest[0].last('error')?.code).toBe('not_host');
    for (const bad of [pack({ slots: { words: [['one']] } }), pack({ slots: { words: [['x'.repeat(11)], ['b']] } }), pack({ gameId: 'other-game' }), pack({ slots: { words: [['a'], ['b']], extra: [['c']] } })]) {
      set(h, host, bad);
      expect(host.last('error')?.code, JSON.stringify(bad)).toBe('bad_command');
    }
    set(h, host, { v: 1, nonsense: true }); // not even a pack: refused at the boundary
    expect(host.last('error')?.code).toBe('bad_message');
    set(h, host, pack({ name: '\u0007 Tidy  name ' }));
    expect(h.lobby().pack!.active!.name).toBe('Tidy name');
    h.send(host, { type: 'host', cmd: { type: 'setPack', gameId: 'no-such-game', pack: null } });
    expect(host.last('error')?.code).toBe('bad_command');
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    set(h, host, null);
    expect(host.last('error')?.code).toBe('bad_command');
    expect(h.lobby().pack).not.toBeNull();
  });

  it('survives hibernation and reaches setup; null goes back to the built-in content', () => {
    const { h, host } = room();
    set(h, host, pack());
    h.restart();
    expect(h.lobby().pack!.active).toEqual({ name: 'Mine', counts: { words: 3 } });
    seen.length = 0;
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    expect(seen).toEqual([{ words: [['one'], ['two'], ['three']] }]);
    h.send(host, { type: 'host', cmd: { type: 'returnToLobby' } });
    set(h, host, null);
    expect(h.lobby().pack!.active).toBeNull();
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    expect(seen.at(-1)).toBeNull();
  });
});


// ---- the room holds 30; each game keeps its own cap; the rest spectate ----

/** WCAG relative luminance of #rrggbb. */
function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
/** Perceptual distance (OKLab) between two seat colors. */
function okDistance(a: string, b: string): number {
  const lab = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const lin = (c: number) => ((c / 255) <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
    const [r, g, bl] = [lin((n >> 16) & 255), lin((n >> 8) & 255), lin(n & 255)];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  };
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

/** Screen + `n` human players (joined in order p1..pn; p1 is first seat) with the 20-cap template selected. */
function bigRoom(n: number) {
  const h = createHarness();
  const tv = h.join('TV', { role: 'screen' });
  const players = Array.from({ length: n }, (_, i) => h.join(`Player ${i + 1}`));
  h.send(tv, { type: 'host', cmd: { type: 'selectGame', gameId: GAME } });
  return { h, tv, players };
}

describe('30 players in the room', () => {
  it('has a seat color for every seat: distinct, readable on the night background, with readable initials', () => {
    expect(PLAYER_COLORS.length).toBeGreaterThanOrEqual(MAX_PLAYERS);
    expect(new Set(PLAYER_COLORS).size).toBe(PLAYER_COLORS.length);
    for (const c of PLAYER_COLORS) {
      expect(contrast(c, '#1a1033'), `${c} on the night background`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(c, inkOn(c)), `initial on ${c}`).toBeGreaterThanOrEqual(4.5);
    }
    for (let i = 0; i < MAX_PLAYERS; i++)
      for (let j = i + 1; j < MAX_PLAYERS; j++)
        expect(okDistance(PLAYER_COLORS[i], PLAYER_COLORS[j]), `${PLAYER_COLORS[i]} vs ${PLAYER_COLORS[j]}`).toBeGreaterThan(0.08);
  });

  it('30 players get 30 distinct colors', () => {
    const { h } = bigRoom(MAX_PLAYERS);
    const colors = h.lobby().players.map((p) => p.color);
    expect(colors).toHaveLength(30);
    expect(new Set(colors).size).toBe(30);
  });

  it('the lobby message at 30 players with a finished game stays well under the message cap', () => {
    const { h, players } = bigRoom(MAX_PLAYERS);
    h.room.runHostCommand({ type: 'start' });
    h.runUntil(() => h.lobby().phase === 'results');
    const bytes = JSON.stringify(h.room.getLobby()).length;
    expect(bytes).toBeLessThan(MAX_MESSAGE_BYTES / 4);
  });

  it('starting a 20-cap game seats exactly 20 (the host-player included); the other 10 spectate', () => {
    const cap = tapDuel.manifest.maxPlayers;
    const h = createHarness();
    const host = h.join('Host');
    const rest = Array.from({ length: 29 }, (_, i) => h.join(`P${i + 1}`));
    h.send(host, { type: 'host', cmd: { type: 'selectGame', gameId: GAME } });
    h.send(host, { type: 'host', cmd: { type: 'start' } });
    expect(host.last('error')).toBeUndefined();
    const lobby = h.lobby();
    expect(lobby.phase).toBe('playing');
    expect(lobby.players).toHaveLength(30);
    expect(lobby.inGame).toHaveLength(cap);
    expect(lobby.inGame).toContain(host.id);
    expect(lobby.inGame).toEqual(lobby.players.slice(0, cap).map((p) => p.id)); // seat order
    h.step();
    h.step();
    for (const c of [host, ...rest.slice(0, cap - 1)]) expect(c.view(), c.id).not.toBeNull();
    for (const c of rest.slice(cap - 1)) {
      expect(c.view(), c.id).toBeNull();
      expect(c.last('error')).toBeUndefined();
      h.send(c, { type: 'action', payload: { type: 'tap' } });
      expect(c.last('error')?.code).toBe('not_in_game');
    }
  });

  it('away players do not take a seat from present ones; disconnected-in-grace ones come last', () => {
    const { h, players } = bigRoom(22);
    const cap = tapDuel.manifest.maxPlayers;
    // p2 is gone for good; p3's socket just dropped (still inside the grace period)
    players[1].disconnect();
    h.clock.advance(LEAVE_GRACE_MS + 1);
    h.room.fireDueTimers();
    players[2].disconnect();
    h.room.runHostCommand({ type: 'start' });
    const seated = h.lobby().inGame;
    expect(seated).toHaveLength(cap);
    expect(seated).not.toContain(players[1].id);
    expect(seated).not.toContain(players[2].id);
    expect(seated).toContain(players[20].id); // late seats that would have missed out in plain order
    expect(seated).toContain(players[21].id);
  });

  it('after the game everyone is back for the next one: spectators get the seats the first group gives up', () => {
    const { h, players } = bigRoom(MAX_PLAYERS);
    h.room.runHostCommand({ type: 'start' });
    const first = h.lobby().inGame;
    const watchers = h.lobby().players.map((p) => p.id).filter((id) => !first.includes(id));
    expect(watchers).toHaveLength(10);
    h.runUntil(() => h.lobby().phase === 'results');
    const ranked = h.lobby().lastResult!.ranking;
    expect(ranked.sort()).toEqual([...first].sort()); // spectators are not in the result
    h.room.runHostCommand({ type: 'returnToLobby' });
    expect(h.lobby().inGame).toEqual([]);
    expect(h.lobby().players).toHaveLength(30);
    // the first 12 players leave for good
    for (const c of players.slice(0, 12)) {
      c.disconnect();
    }
    h.clock.advance(LEAVE_GRACE_MS + 1);
    h.room.fireDueTimers();
    h.clock.advance(RECENT_DROP_MS);
    h.room.runHostCommand({ type: 'start' });
    const second = h.lobby().inGame;
    expect(second).toHaveLength(18);
    for (const id of watchers) expect(second).toContain(id);
  });
});

describe('planSeats', () => {
  const mk = (id: string, o: Partial<{ isBot: boolean; isHost: boolean; connected: boolean; away: boolean; dropped: boolean }> = {}) => ({
    id,
    isBot: false,
    isHost: false,
    connected: true,
    away: false,
    ...o,
  });
  const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

  it('seats everyone, in seat order, when the game fits', () => {
    const ps = [mk('a'), mk('b'), mk('c')];
    const plan = planSeats(ps, 5);
    expect(ids(plan.seated)).toEqual(['a', 'b', 'c']);
    expect(plan.watching).toEqual([]);
  });

  it('keeps the host-player seated even at the end of the seat order', () => {
    const ps = [mk('a'), mk('b'), mk('c'), mk('d', { isHost: true })];
    const plan = planSeats(ps, 2);
    expect(ids(plan.seated)).toEqual(['a', 'd']);
    expect(ids(plan.watching)).toEqual(['b', 'c']);
  });

  it('prefers connected humans, then bots, then players in their grace period; never the away', () => {
    const ps = [
      mk('away', { away: true, connected: false }),
      mk('grace', { connected: false }),
      mk('bot', { isBot: true }),
      mk('h1'),
      mk('h2'),
    ];
    expect(ids(planSeats(ps, 2).seated)).toEqual(['h1', 'h2']);
    expect(ids(planSeats(ps, 3).seated)).toEqual(['bot', 'h1', 'h2']);
    expect(ids(planSeats(ps, 4).seated)).toEqual(['grace', 'bot', 'h1', 'h2']);
    expect(ids(planSeats(ps, 9).watching)).toEqual([]);
  });

  it('seats the recently dropped last, without counting them toward the minimum', () => {
    const asleep = mk('asleep', { away: true, dropped: true, connected: false });
    const ps = [asleep, mk('grace', { connected: false }), mk('h1'), mk('h2')];
    expect(ids(planSeats(ps, 9).seated)).toEqual(['asleep', 'grace', 'h1', 'h2']);
    expect(ids(planSeats(ps, 3).watching)).toEqual(['asleep']);
    expect(readyCount(ps)).toBe(2);
  });
});

describe('a phone that fell asleep before Start', () => {
  /** A full enough room of `gameId` (host, bots, one sleeper); the sleeper's phone has dropped past the grace period. */
  function sleeperRoom(gameId: string) {
    const h = createHarness();
    const screen = h.join('TV', { role: 'screen' });
    const sleeper = h.join('Sleepy');
    const host = (cmd: HostCmd) => expect(h.room.runHostCommand(cmd)).toBeNull();
    host({ type: 'selectGame', gameId });
    host({ type: 'addBots', count: serverGames[gameId].manifest.minPlayers });
    const token = sleeper.welcome()!.token;
    sleeper.disconnect();
    h.clock.advance(LEAVE_GRACE_MS + 1);
    h.room.fireDueTimers();
    return { h, screen, sleeper, token, start: () => host({ type: 'start' }) };
  }

  it.each(Object.keys(serverGames))('%s seats them, plays on without them, and lets them back in', (gameId) => {
    const { h, sleeper, token, start } = sleeperRoom(gameId);
    start();
    expect(h.lobby().inGame).toContain(sleeper.id);
    const back = h.join('Sleepy', { token });
    expect(back.id).toBe(sleeper.id);
    expect(back.view()).not.toBeNull();
    h.runUntil(() => h.lobby().phase === 'results');
  });

  it.each(Object.keys(serverGames))('%s finishes if they never come back', (gameId) => {
    const { h, start } = sleeperRoom(gameId);
    start();
    h.runUntil(() => h.lobby().phase === 'results');
  });

  it('does not seat someone who has been gone a long while', () => {
    const { h, sleeper, start } = sleeperRoom(GAME);
    h.clock.advance(RECENT_DROP_MS);
    start();
    expect(h.lobby().inGame).not.toContain(sleeper.id);
  });
});
