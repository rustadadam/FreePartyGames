// Recorded clips: a game's voice lines and recorded effects, for moments a synth cue can't carry
// (the host speaking, a crowd, a splash). They go through the same gate as synth effects (sfx.ts):
// only the room's audio device plays them, the Sound effects setting applies, and useSfxHold
// silences them. Voice lines also follow the Voices setting.
//
//   const clips = defineClips(import.meta.glob('./audio/*.mp3', { eager: true, query: '?url', import: 'default' }), {
//     hit: { files: ['hit-1', 'hit-2'], voice: true, priority: 2 },
//     splash: { files: ['sfx-splash'] },
//   });
//   clips('hit');
//
// When a line plays is the game's moment table's call (kit/moments.ts), not the clip's.
//
// Files are fetched and decoded once, and only once this device becomes the audio device, so
// other phones never download them. A clip that is not ready yet is skipped, never queued.
//
// Voice lines share one voice: a line never starts over another. A newer line plays only when
// its priority is higher than the one speaking (which it then cuts off), so in a busy moment the
// most important line wins and the rest are dropped. Voice lines duck the music while they play.
import { byFileName } from '../globUrls';
import { audioCtx, duck, sfxOut } from './engine';
import { sfx } from './sfx';

export interface ClipSpec {
  /** File names without the extension, as glob keys end (`hit-1` for './audio/hit-1.mp3'). */
  files: readonly string[];
  /** A spoken line: one at a time, ducks the music. */
  voice?: boolean;
  /** Voice lines only: who wins when two lines overlap. Default 1. */
  priority?: number;
  /** Loudness multiplier, 0..1. Default 1. */
  vol?: number;
}

export interface ClipPlayOpts {
  /** Start this many ms from now. */
  delay?: number;
  /** A voice line that cuts off whatever is being said, whatever its priority (a phase change). */
  force?: boolean;
}

interface Speaking {
  src: AudioBufferSourceNode;
  priority: number;
  end: number;
}

let speaking: Speaking | null = null;

/** Stops a line mid-sentence (the game is paused). */
export function hush(): void {
  try {
    speaking?.src.stop();
  } catch {
    /* already stopped */
  }
  speaking = null;
}

// Turning Voices (or Sound effects) off stops a line mid-sentence rather than letting it finish.
sfx.subscribe(() => {
  if (!sfx.state.voices || !sfx.state.enabled) hush();
});

class ClipBank {
  private buffers = new Map<string, AudioBuffer>();
  private loading = false;
  private played = new Map<string, string[]>();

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

  /** A ready file of `key`, from a shuffled bag: no take plays again until the others have. */
  pick(key: string, files: readonly string[]): AudioBuffer | null {
    const played = this.played.get(key) ?? [];
    const f = nextTake(
      files.filter((f) => this.buffers.has(f)),
      played,
    );
    if (!f) return null;
    this.played.set(key, played.length && !played.includes(f) ? [...played, f] : [f]);
    return this.buffers.get(f) ?? null;
  }
}

/**
 * The next take from `ready`: a random one not in `played` (this round of the bag). When every
 * take has played, a new round starts, never with the take that just played.
 */
export function nextTake(ready: readonly string[], played: readonly string[], random = Math.random): string | null {
  let choices = ready.filter((f) => !played.includes(f));
  if (!choices.length) choices = ready.length > 1 ? ready.filter((f) => f !== played[played.length - 1]) : [...ready];
  return choices.length ? choices[Math.floor(random() * choices.length)] : null;
}

/**
 * A game's recorded clips, typed by name. `urls` is the game's `import.meta.glob(..., { query: '?url' })`
 * of its audio folder. `.missing` lists files a spec names that the folder lacks, `.unused` files no spec plays.
 */
export function defineClips<K extends string>(
  urls: Record<string, string>,
  specs: Record<K, ClipSpec>,
): ((name: K, o?: ClipPlayOpts) => boolean) & { names: K[]; missing: string[]; unused: string[] } {
  const files = byFileName(urls);
  const bank = new ClipBank(files);
  /** Plays `name`; true when it started (false when skipped by the gate or a busier line). */
  const play = (name: K, o: ClipPlayOpts = {}): boolean => {
    const spec = specs[name];
    if (!sfx.allowed() || (spec.voice && !sfx.state.voices)) return false;
    const ctx = audioCtx();
    const out = sfxOut();
    if (!ctx || !out) return false;
    const t = ctx.currentTime + 0.01 + Math.max(0, o.delay ?? 0) / 1000;
    const priority = spec.priority ?? 1;
    if (spec.voice && speaking && speaking.end > t) {
      if (priority <= speaking.priority && !o.force) return false;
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
