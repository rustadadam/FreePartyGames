// Recorded clips: a game's voice lines and recorded effects, for moments a synth cue can't carry
// (the host speaking, a crowd, a splash). They go through the same gate as synth effects (sfx.ts):
// only the room's audio device plays them, the Sound effects setting applies, and useSfxHold
// silences them. Voice lines also follow the Voices setting.
//
//   const clips = defineClips(import.meta.glob('./audio/*.mp3', { eager: true, query: '?url', import: 'default' }), {
//     land: { files: ['land-1', 'land-2'], voice: true, chance: 0.4, priority: 1 },
//     splash: { files: ['sfx-splash'] },
//   });
//   clips('land');
//
// Files are fetched and decoded once, and only once this device becomes the audio device, so
// other phones never download them. A clip that is not ready yet is skipped, never queued.
//
// Voice lines share one voice: a line never starts over another. A newer line plays only when
// its priority is higher than the one speaking (which it then cuts off), so in a busy moment the
// most important line wins and the rest are dropped. Voice lines duck the music while they play.
import { audioCtx, duck, sfxOut } from './engine';
import { sfx } from './sfx';

export interface ClipSpec {
  /** File names without the extension, as glob keys end (`land-1` for './audio/land-1.mp3'). */
  files: readonly string[];
  /** A spoken line: one at a time, ducks the music. */
  voice?: boolean;
  /** Plays this share of the times it is called (0..1), so a frequent moment isn't narrated every time. */
  chance?: number;
  /** Voice lines only: who wins when two lines overlap. Default 1. */
  priority?: number;
  /** Loudness multiplier, 0..1. Default 1. */
  vol?: number;
}

interface Speaking {
  src: AudioBufferSourceNode;
  priority: number;
  end: number;
}

let speaking: Speaking | null = null;

// Turning Voices (or Sound effects) off stops a line mid-sentence rather than letting it finish.
sfx.subscribe(() => {
  if (!speaking || (sfx.state.voices && sfx.state.enabled)) return;
  try {
    speaking.src.stop();
  } catch {
    /* already stopped */
  }
  speaking = null;
});

/** Glob result -> url by bare file name. */
function byName(urls: Record<string, string>): Map<string, string> {
  return new Map(Object.entries(urls).map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, ''), url]));
}

class ClipBank {
  private buffers = new Map<string, AudioBuffer>();
  private loading = false;
  private last = new Map<string, string>();

  constructor(private urls: Map<string, string>) {
    if (sfx.state.device) this.load();
    else {
      const off = sfx.subscribe(() => {
        if (!sfx.state.device) return;
        off();
        this.load();
      });
    }
  }

  private load(): void {
    const ctx = audioCtx();
    if (!ctx || this.loading) return;
    this.loading = true;
    for (const [name, url] of this.urls) {
      fetch(url)
        .then((r) => r.arrayBuffer())
        .then((data) => ctx.decodeAudioData(data))
        .then((buf) => this.buffers.set(name, buf))
        .catch(() => {}); // offline or an odd codec: that clip stays silent, the game goes on
    }
  }

  /** A random ready file of `key`, not the one it played last when there is a choice. */
  pick(key: string, files: readonly string[]): AudioBuffer | null {
    const ready = files.filter((f) => this.buffers.has(f));
    const choices = ready.length > 1 ? ready.filter((f) => f !== this.last.get(key)) : ready;
    if (!choices.length) return null;
    const f = choices[Math.floor(Math.random() * choices.length)];
    this.last.set(key, f);
    return this.buffers.get(f) ?? null;
  }
}

/**
 * A game's recorded clips, typed by name. `urls` is the game's `import.meta.glob(..., { query: '?url' })`
 * of its audio folder. `.missing` lists files a spec names that the folder lacks, `.unused` files no spec plays.
 */
export function defineClips<K extends string>(
  urls: Record<string, string>,
  specs: Record<K, ClipSpec>,
): ((name: K, o?: { delay?: number }) => boolean) & { names: K[]; missing: string[]; unused: string[] } {
  const files = byName(urls);
  const bank = new ClipBank(files);
  /** Plays `name`; true when it started (false when skipped by the gate, `chance` or a busier line). */
  const play = (name: K, o: { delay?: number } = {}): boolean => {
    const spec = specs[name];
    if (!sfx.allowed() || (spec.voice && !sfx.state.voices)) return false;
    if (spec.chance !== undefined && Math.random() >= spec.chance) return false;
    const ctx = audioCtx();
    const out = sfxOut();
    if (!ctx || !out) return false;
    const t = ctx.currentTime + 0.01 + Math.max(0, o.delay ?? 0) / 1000;
    const priority = spec.priority ?? 1;
    if (spec.voice && speaking && speaking.end > t) {
      if (priority <= speaking.priority) return false;
      try {
        speaking.src.stop(t);
      } catch {
        /* already stopped */
      }
    }
    const buf = bank.pick(name, spec.files);
    if (!buf) return false;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = Math.max(0, Math.min(1, spec.vol ?? 1));
    src.connect(g).connect(out);
    src.onended = () => g.disconnect();
    src.start(t);
    if (spec.voice) {
      speaking = { src, priority, end: t + buf.duration };
      duck(buf.duration, 0.45, t - ctx.currentTime);
    }
    return true;
  };
  // Files a spec names that the folder lacks, and files no spec plays (tests check both are empty).
  const named = Object.values<ClipSpec>(specs).flatMap((s) => s.files);
  const missing = named.filter((f) => !files.has(f));
  const unused = [...files.keys()].filter((f) => !named.includes(f));
  return Object.assign(play, { names: Object.keys(specs) as K[], missing, unused });
}
