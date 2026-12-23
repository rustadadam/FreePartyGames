// The page's two AudioContexts. Music has its own with a long output buffer, so a busy or slow
// device doesn't drop beats; effects, clips and game synths keep a short one, so they land on time.
//
//   music decks -> musicBus ------> destination      (musicCtx, latencyHint 'playback')
//   effects ----> sfxBus ---------> destination      (audioCtx, 'interactive', through a gentle compressor)
//
// Ducking lowers musicBus for a moment under a big stinger or a spoken line. Browsers only start
// audio inside a user gesture, so bindUnlock() resumes both on the first tap or key press anywhere.

type AudioCtor = typeof AudioContext;

let ctx: AudioContext | null = null;
let songs: AudioContext | null = null;
let musicBus: GainNode | null = null;
let sfxBus: GainNode | null = null;
let noise: AudioBuffer | null = null;
let unlockBound = false;
const unlockFns = new Set<() => void>();

/** Effects sit a little under the music's 0.5 so stingers pop without blasting. */
const SFX_LEVEL = 0.55;

function newContext(latencyHint: AudioContextLatencyCategory): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  return Ctor ? new Ctor({ latencyHint }) : null;
}

/** The context for effects, created on first use. Null where Web Audio is missing. */
export function audioCtx(): AudioContext | null {
  if (ctx) return ctx;
  ctx = newContext('interactive');
  if (!ctx) return null;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 4;
  comp.connect(ctx.destination);
  sfxBus = ctx.createGain();
  sfxBus.gain.value = SFX_LEVEL;
  sfxBus.connect(comp);
  return ctx;
}

/** The music's own context, created on first use (only the device that plays music needs it). */
export function musicCtx(): AudioContext | null {
  if (songs) return songs;
  songs = newContext('playback');
  if (!songs) return null;
  musicBus = songs.createGain();
  musicBus.connect(songs.destination);
  return songs;
}

export function running(): boolean {
  return ctx?.state === 'running';
}

/** Where music decks connect (ducked under stingers). */
export function musicOut(): AudioNode | null {
  return musicCtx() ? musicBus : null;
}

/** Where sound effects connect. */
export function sfxOut(): AudioNode | null {
  return audioCtx() ? sfxBus : null;
}

/** Half a second of white noise (fixed LCG, so it is identical on every device). */
export function noiseBuffer(): AudioBuffer | null {
  const c = audioCtx();
  if (!c) return null;
  if (!noise) {
    noise = c.createBuffer(1, Math.floor(c.sampleRate * 0.5), c.sampleRate);
    const ch = noise.getChannelData(0);
    let x = 0x1234567;
    for (let i = 0; i < ch.length; i++) {
      x = (Math.imul(x, 1103515245) + 12345) >>> 0;
      ch[i] = (x / 0xffffffff) * 2 - 1;
    }
  }
  return noise;
}

/** A dip's edges: quick enough to make room, slow enough not to sound like a missed beat. */
const DUCK_ATTACK_S = 0.15;
const DUCK_RELEASE_S = 0.6;
/** How far a stinger drops the music (a spoken line asks for its own depth). */
const DUCK_DEPTH = 0.5;

export interface Duck {
  /** Music context time the music starts coming back. */
  until: number;
  /** Its level until then, 0..1. */
  depth: number;
}

/** A duck still holding at `at` is never cut short or made shallower by a newer one. */
export function mergeDuck(held: Duck | null, next: Duck, at: number): Duck {
  if (!held || held.until <= at) return next;
  return { until: Math.max(held.until, next.until), depth: Math.min(held.depth, next.depth) };
}

let ducked: Duck | null = null;

/** A length of time safe to schedule with: finite and never negative. */
const span = (s: number): number => (Number.isFinite(s) && s > 0 ? s : 0);

/**
 * Drops the music to `depth` for `holdS` seconds, starting `delayS` from now, then brings it back.
 * Overlapping ducks add up (mergeDuck).
 */
export function duck(holdS: number, depth = DUCK_DEPTH, delayS = 0): void {
  if (!songs || !musicBus) return;
  const g = musicBus.gain;
  const now = songs.currentTime;
  // Callers take the delay off the effects clock, which may have moved on: it can come out just below
  // zero, and a time before this context's 0 throws.
  const start = now + span(delayS);
  ducked = mergeDuck(ducked, { until: start + DUCK_ATTACK_S + span(holdS), depth }, now);
  g.cancelScheduledValues(now);
  g.setValueAtTime(g.value, now);
  g.setValueAtTime(g.value, start); // a delayed duck waits for its sound
  g.linearRampToValueAtTime(ducked.depth, start + DUCK_ATTACK_S);
  g.setValueAtTime(ducked.depth, ducked.until);
  g.linearRampToValueAtTime(1, ducked.until + DUCK_RELEASE_S);
}

/** Seconds into a song where its audible part ends: the end of the last 50 ms above -40 dBFS. */
export function audibleEnd(samples: Float32Array, rate: number): number {
  const size = Math.round(rate * 0.05);
  for (let end = samples.length; end > 0; end -= size) {
    const from = Math.max(0, end - size);
    let power = 0;
    for (let i = from; i < end; i++) power += samples[i] * samples[i];
    if (power / (end - from) > 1e-4) return end / rate;
  }
  return samples.length / rate; // silent all through: nothing to cut
}

/** Resumes a context inside a gesture. The silent blip is what finally unlocks iOS Safari. */
function wake(c: AudioContext): void {
  if (c.state !== 'running') void c.resume().then(() => unlockFns.forEach((fn) => fn()), () => {});
  const o = c.createOscillator();
  const g = c.createGain();
  g.gain.value = 0;
  o.connect(g).connect(c.destination);
  o.start();
  o.stop(c.currentTime + 0.01);
}

export function unlock(): void {
  const c = audioCtx();
  if (!c) return;
  wake(c);
  if (songs) wake(songs);
  unlockFns.forEach((fn) => fn());
}

/** Unlock on the first tap or key press anywhere (bound once, on the device that plays audio). */
export function bindUnlock(onUnlock?: () => void): void {
  if (onUnlock) unlockFns.add(onUnlock);
  if (unlockBound || typeof document === 'undefined') return;
  unlockBound = true;
  document.addEventListener('pointerdown', unlock, true);
  document.addEventListener('keydown', unlock, true);
}
