// Background music: the lobby song and one song per game, played by one device per room
// (the TV, or the host's phone when there is no TV).
//
// Songs are files in /songs named `<game id>.mp3` or `lobby.mp3`. Either may have more than one
// (`lobby2.mp3`, `my-game2.mp3`, ...): one is picked at random each time a game starts or the room
// comes back to the lobby. A game without a file plays in silence. Adding a song needs no code change.
//
// Each song is downloaded once and played from a blob URL: Cloudflare's static assets ignore
// HTTP Range requests, which Safari needs to play a plain <audio src>. Two players crossfade
// between songs and across each song's loop point, through Web Audio gain nodes because iOS
// ignores HTMLAudioElement.volume. A loop starts again where the song stops being audible, not where
// the file ends (songs end in a few seconds of near silence). The decks feed the engine's music bus,
// in a context of its own, which effects and spoken lines duck (engine.ts).
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Lobby } from '../../shared/types';
import { byFileName } from '../globUrls';
import { audibleEnd, bindUnlock, musicCtx, musicOut } from './engine';

const FILES = import.meta.glob('../../../songs/*.mp3', { eager: true, query: '?url', import: 'default' }) as Record<
  string,
  string
>;
const SONGS: Record<string, string> = Object.fromEntries(byFileName(FILES));

/** Every key's songs: `lobby.mp3`, `lobby2.mp3` are both `lobby` (tests/songs.test.ts uses the same rule). */
const BY_KEY: Record<string, string[]> = {};
for (const name of Object.keys(SONGS).sort()) (BY_KEY[name.replace(/\d+$/, '')] ??= []).push(SONGS[name]);
const last: Record<string, string> = {};

/** One of the songs for `lobby` or a game id, never the one it played last when there is a choice. */
export function songFor(key: string): string | null {
  const all = BY_KEY[key] ?? [];
  const choices = all.length > 1 ? all.filter((u) => u !== last[key]) : all;
  if (!choices.length) return null;
  return (last[key] = choices[Math.floor(Math.random() * choices.length)]);
}

const VOLUME = 0.5;
/** A song leaving fades out over this; a song arriving is up at once, so its opening is heard. */
const FADE_S = 1.5;
const FADE_IN_S = 0.2;
/** The near silence a song is assumed to end in until its audio has been measured. */
const TAIL_S = 3;
/** `timeupdate` comes about this often: loop this much early rather than late. */
const JOIN_S = 0.25;
const STORE_KEY = 'fpg:music';

interface Deck {
  el: HTMLAudioElement;
  gain: GainNode | null;
  /** The song on this deck. */
  url: string | null;
  /** Bumped whenever the deck is reassigned, so a stale fade-out never pauses it. */
  gen: number;
}

export interface MusicState {
  /** This device has a song it should be playing (ignoring mute). */
  wanted: boolean;
  enabled: boolean;
  /** The browser is holding audio back until someone taps the page. */
  blocked: boolean;
}

class Music {
  private decks: Deck[] = [];
  private live = 0;
  private url: string | null = null;
  private crossing = false;
  /** The game is paused: no deck plays. */
  private held = false;
  private blobs = new Map<string, Promise<string>>();
  /** Where each downloaded song stops being audible, in seconds. */
  private ends = new Map<string, number>();
  private listeners = new Set<() => void>();
  state: MusicState = { wanted: false, enabled: readEnabled(), blocked: false };

  /** Play this song (looping), crossfading from whatever is on; null fades to silence. */
  play(url: string | null): void {
    if (url === this.url) return;
    this.url = url;
    this.set({ wanted: url !== null });
    this.apply();
  }

  setEnabled(on: boolean): void {
    try {
      localStorage.setItem(STORE_KEY, on ? '1' : '0');
    } catch {
      /* private mode: the choice lasts for this page only */
    }
    this.set({ enabled: on });
    this.apply();
  }

  /** Stops the song where it is, or carries on from there (a song changed meanwhile fades in). */
  setHeld(on: boolean): void {
    if (on === this.held) return;
    this.held = on;
    if (on) {
      for (const d of this.decks) d.el.pause();
      return;
    }
    const deck = this.decks[this.live];
    if (deck && this.url && deck.url === this.url && this.state.enabled) void this.start(deck);
    else this.apply();
  }

  /** Called from a tap (engine.bindUnlock): browsers only start audio inside a user gesture. */
  unlock(): void {
    if (this.state.blocked && this.url && this.state.enabled) {
      const deck = this.decks[this.live];
      if (deck?.el.src) void this.start(deck);
      else this.apply();
    }
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private set(patch: Partial<MusicState>): void {
    this.state = { ...this.state, ...patch };
    for (const fn of this.listeners) fn();
  }

  private apply(): void {
    if (!this.url || !this.state.enabled) {
      for (const d of this.decks) this.fadeOut(d);
      return;
    }
    musicCtx(); // made now, so the first tap can start it
    bindUnlock(() => this.unlock());
    void this.switchTo(this.url);
  }

  /** Start `url` from the top on the idle deck and crossfade to it. */
  private async switchTo(url: string): Promise<void> {
    let src: string;
    try {
      src = await this.blob(url);
    } catch {
      return; // offline or missing file: stay silent rather than break the room
    }
    if (url !== this.url || !this.state.enabled || this.held) return; // changed while downloading
    const prev = this.decks[this.live];
    this.live = this.decks.length < 2 ? this.decks.length : 1 - this.live;
    const next = this.deck(this.live);
    next.gen++;
    next.url = url;
    next.el.src = src;
    next.el.currentTime = 0;
    if (prev && prev !== next) this.fadeOut(prev);
    await this.start(next);
  }

  private async start(deck: Deck): Promise<void> {
    if (this.held) return;
    try {
      await deck.el.play();
      if (this.held) return deck.el.pause();
      if (deck !== this.decks[this.live]) return; // replaced while starting: it is fading out
      const ctx = musicCtx();
      if (ctx && ctx.state !== 'running') await ctx.resume().catch(() => {});
      const running = !ctx || ctx.state === 'running';
      this.set({ blocked: !running });
      this.fadeIn(deck);
    } catch {
      if (!this.held) this.set({ blocked: true }); // NotAllowedError: wait for a tap (see bindUnlock)
    }
  }

  /** Where the song goes quiet, start it again on the other deck so the loop never gaps. */
  private nearEnd(i: number): void {
    const deck = this.decks[i];
    if (i !== this.live || this.crossing || !this.url || !deck) return;
    const end = (deck.url ? this.ends.get(deck.url) : undefined) ?? deck.el.duration - TAIL_S;
    const left = end - deck.el.currentTime;
    if (!Number.isFinite(left) || left > JOIN_S) return;
    this.crossing = true;
    void this.switchTo(this.url).finally(() => (this.crossing = false));
  }

  private fadeIn(deck: Deck): void {
    const ctx = musicCtx();
    if (!deck.gain || !ctx) {
      deck.el.volume = VOLUME;
      return;
    }
    const g = deck.gain.gain;
    const now = ctx.currentTime;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(VOLUME, now + FADE_IN_S);
  }

  private fadeOut(deck: Deck): void {
    const gen = deck.gen;
    const ctx = musicCtx();
    if (deck.gain && ctx) {
      const g = deck.gain.gain;
      const now = ctx.currentTime;
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(0, now + FADE_S);
    }
    setTimeout(() => {
      if (deck.gen === gen && (this.decks[this.live] !== deck || !this.url || !this.state.enabled)) deck.el.pause();
    }, FADE_S * 1000);
  }

  private deck(i: number): Deck {
    let d = this.decks[i];
    if (d) return d;
    const el = new Audio();
    el.preload = 'auto';
    el.addEventListener('timeupdate', () => this.nearEnd(i));
    let gain: GainNode | null = null;
    const ctx = musicCtx();
    const out = musicOut();
    if (ctx && out) {
      gain = ctx.createGain();
      gain.gain.value = 0;
      ctx.createMediaElementSource(el).connect(gain).connect(out);
    } else {
      el.volume = 0;
    }
    d = { el, gain, url: null, gen: 0 };
    this.decks[i] = d;
    return d;
  }

  private blob(url: string): Promise<string> {
    let p = this.blobs.get(url);
    if (!p) {
      p = fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error(`song ${r.status}`);
          return r.blob();
        })
        .then((b) => {
          void this.measure(url, b);
          return URL.createObjectURL(b);
        });
      p.catch(() => this.blobs.delete(url)); // let a later switch retry
      this.blobs.set(url, p);
    }
    return p;
  }

  /** Decodes the song once to find where it goes quiet. Failing that, TAIL_S stands in. */
  private async measure(url: string, song: Blob): Promise<void> {
    try {
      const audio = await musicCtx()?.decodeAudioData(await song.arrayBuffer());
      if (audio) this.ends.set(url, audibleEnd(audio.getChannelData(0), audio.sampleRate));
    } catch {
      /* an odd browser or codec: the loop still works */
    }
  }
}

function readEnabled(): boolean {
  try {
    return localStorage.getItem(STORE_KEY) !== '0';
  } catch {
    return true;
  }
}

export const music = new Music();

/**
 * Plays the right song for this room on this device. The TV plays when there is one;
 * otherwise the host's phone does. Lobby and results share one lobby song, picked at random
 * each time a game ends (or the room opens), so it keeps playing from results into the lobby.
 */
export function useRoomMusic(lobby: Lobby | null, plays: boolean): void {
  // The game's song starts as the curtain falls, under the Prince's welcome.
  const key = lobby?.phase === 'playing' && lobby.currentGameId ? lobby.currentGameId : (lobby?.curtain?.gameId ?? 'lobby');
  const song = useMemo(() => songFor(key), [key]);
  const url = plays && lobby ? song : null;
  useEffect(() => music.play(url), [url]);
  useEffect(() => () => music.play(null), []);
}

export function useMusicState(): MusicState {
  const [state, setState] = useState(music.state);
  useEffect(() => {
    setState(music.state); // it may have changed between this render and the subscription
    return music.subscribe(() => setState(music.state));
  }, []);
  return state;
}
