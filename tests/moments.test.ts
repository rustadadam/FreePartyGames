// Invariant (owner decision, docs/DESIGN.md "The host announces, he doesn't narrate"): after the host speaks or
// pops up he stays quiet for QUIET_MS once he is gone; a phase change still plays; and he only
// pops up when his line actually starts; a title card shows on its own; a game explains itself once
// per room; a routine moment speaks only its share of the time; no take repeats until the others have
// played.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTake } from '../src/client/audio/clips';
import { sfx } from '../src/client/audio/sfx';
import { defineMoments, firstTimeInRoom, QUIET_MS } from '../src/client/kit/moments';

const shot = { src: 'prince.webp', side: 'right' } as const;

describe('host moments', () => {
  let spoken: string[];
  const clips = (name: string) => (spoken.push(name), true);
  const moment = () =>
    defineMoments(clips, {
      phase: { line: 'phaseLine', shots: [shot], phase: true, holdMs: 2000 },
      big: { sounds: ['ooh'], line: 'bigLine', shots: [shot], holdMs: 2000 },
    });
  beforeEach(() => {
    spoken = [];
    vi.useFakeTimers();
    vi.setSystemTime(0);
  });
  afterEach(() => vi.useRealTimers());

  it('stays quiet for QUIET_MS after the host leaves, but keeps sound effects', () => {
    const m = moment();
    expect(m('big')).not.toBeNull();
    vi.setSystemTime(2000 + QUIET_MS - 1);
    expect(m('big')).toBeNull();
    expect(spoken).toEqual(['ooh', 'bigLine', 'ooh']);
    vi.setSystemTime(2000 + QUIET_MS);
    expect(m('big')).not.toBeNull();
  });

  it('lets a phase change through the quiet gap', () => {
    const m = moment();
    m('big');
    vi.setSystemTime(500);
    expect(m('phase')).not.toBeNull();
    expect(spoken).toContain('phaseLine');
  });

  it('shows no figure when the line did not start', () => {
    const silent = defineMoments(() => false, { big: { line: 'x', shots: [shot] } });
    expect(silent('big')).toBeNull();
  });

  it('shows a title card even with no figure', () => {
    const m = defineMoments(clips, { duel: { line: 'duel', title: 'The Royal Duel', phase: true } });
    expect(m('duel')).toMatchObject({ title: 'The Royal Duel', shots: [] });
  });

  it('explains a game once per room', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('sessionStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) });
    expect(firstTimeInRoom('ABCD', 'royal-decree')).toBe(true);
    expect(firstTimeInRoom('ABCD', 'royal-decree')).toBe(false);
    expect(firstTimeInRoom('ABCD', 'wiki-what')).toBe(true);
    expect(firstTimeInRoom('WXYZ', 'royal-decree')).toBe(true);
    vi.unstubAllGlobals();
  });

  it('gives a routine moment a line only its share of the time, unless sure', () => {
    let roll = 0.9;
    const m = defineMoments(clips, { page: { line: 'page', phase: true, chance: 1 / 3 } }, { random: () => roll });
    m('page');
    expect(spoken).toEqual([]);
    m('page', { sure: true });
    expect(spoken).toEqual(['page']);
    roll = 0.1;
    m('page');
    expect(spoken).toEqual(['page', 'page']);
  });

  it('plays every take before any repeats, and never the same take twice in a row', () => {
    const takes = ['a', 'b', 'c'];
    for (let run = 0; run < 50; run++) {
      const played: string[] = [];
      let round: string[] = [];
      for (let i = 0; i < 9; i++) {
        const t = nextTake(takes, round)!;
        expect(t).not.toBe(played[played.length - 1]);
        round = round.length && !round.includes(t) ? [...round, t] : [t];
        played.push(t);
      }
      for (let r = 0; r < 3; r++) expect(new Set(played.slice(r * 3, r * 3 + 3)).size).toBe(3);
    }
  });

  it('hides the host with Pop-ups off, and with Voices off; Pop-ups off keeps his voice', () => {
    sfx.setVoices(true);
    sfx.setPopups(true);
    expect(sfx.popupsShown).toBe(true);
    sfx.setPopups(false);
    expect(sfx.popupsShown).toBe(false);
    expect(sfx.state.voices).toBe(true);
    sfx.setPopups(true);
    sfx.setVoices(false);
    expect(sfx.popupsShown).toBe(false);
    sfx.setVoices(true);
  });

  it('takes turns between alternate poses', () => {
    const a = { src: 'a.webp', side: 'right' } as const;
    const b = { src: 'b.webp', side: 'right' } as const;
    const m = defineMoments(clips, { open: { line: 'open', shots: [a, b], alternate: true, phase: true } });
    expect(m('open')?.shots).toEqual([a]);
    expect(m('open')?.shots).toEqual([b]);
    expect(m('open')?.shots).toEqual([a]);
  });
});

// Every game with a host must hand its welcome to the curtain, or the Prince
// stands silent while the curtain is down (Alphabet Soup once missed it).
describe('curtain welcome', () => {
  it('every hosted game exports welcome', async () => {
    const { readdirSync, readFileSync, existsSync } = await import('node:fs');
    const dir = 'src/games';
    const missing = readdirSync(dir).filter((g) => {
      const ui = `${dir}/${g}/ui.tsx`;
      if (g.startsWith('_') || !existsSync(`${dir}/${g}/cast.ts`) || !existsSync(ui)) return false;
      return !/welcome: moment/.test(readFileSync(ui, 'utf8'));
    });
    expect(missing).toEqual([]);
  });
});
