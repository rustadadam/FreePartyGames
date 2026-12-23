// A character popping up from the bottom edge of the TV stage for a moment (the Prince cheering,
// the King stumbling in), like a puppet over the edge of a theatre, and the title card that marks
// a big phase ("The Grand Conspiracy"), a parchment banner sweeping across the stage. One cue shows one
// to two figures, one per side, a title, or both; a newer cue replaces the one on screen. Only transform animates, the
// images are decoded up front (`preload`), and it never takes taps. It is decoration that echoes
// what the room already hears and sees, so screen readers skip it.
//
//   const [cameo, setCameo] = useState<CameoCue | null>(null);
//   setCameo({ id: ++n, shots: [{ src: princeLaugh, side: 'right' }], holdMs: 1800 });
//   <Cameo cue={cameo} preload={Object.values(ART)} />
//
// TV only: put it inside a game's Screen. The shell's stage is its positioning box. The figures
// follow the room menu's Pop-ups switch (off with Voices too); a title card always shows.
import { useEffect, useState } from 'preact/hooks';
import { showsPopups, useSfxState } from '../audio/sfx';

export interface CameoShot {
  src: string;
  side: 'left' | 'right';
  /** Which way the figure looks in its image. It is mirrored when that would face off-screen, so it always faces the middle. */
  faces?: 'left' | 'right';
  /** Height on the TV in --u (default 44). Smaller over results, so he never covers the game. */
  height?: number;
}

/** Mirror a figure that would look away from the middle of the screen. */
const outward = (s: CameoShot) => s.faces === s.side;

export interface CameoCue {
  /** Bump for every new cue, even with the same shots, so it plays again. */
  id: number;
  shots: readonly CameoShot[];
  /** A title card's words, for the few phases big enough to name on screen. */
  title?: string;
  /** How long it stays up, rise and fall included. Default CAMEO_HOLD_MS. */
  holdMs?: number;
}

export interface CameoProps {
  cue: CameoCue | null;
  /** Every image the game may show, decoded once on mount so a cue never waits on the network. */
  preload?: readonly string[];
}

const RISE_MS = 380;
export const CAMEO_HOLD_MS = 1800;

export function Cameo({ cue, preload }: CameoProps) {
  const [shown, setShown] = useState<CameoCue | null>(null);

  useEffect(() => {
    for (const src of preload ?? []) {
      const img = new Image();
      img.src = src;
      void img.decode?.().catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!cue) return;
    setShown(cue);
    // Timed in JS, not by animationend, so it also clears under reduced motion.
    const id = setTimeout(() => setShown((s) => (s === cue ? null : s)), cue.holdMs ?? CAMEO_HOLD_MS);
    return () => clearTimeout(id);
  }, [cue?.id]);

  const shots = showsPopups(useSfxState()) ? (shown?.shots ?? []) : [];
  if (!shown || (!shots.length && !shown.title)) return null;
  const hold = shown.holdMs ?? CAMEO_HOLD_MS;
  return (
    <div class="k-cameo" aria-hidden="true" style={{ '--cameo-hold': `${hold}ms`, '--cameo-rise': `${RISE_MS}ms` }}>
      {shown.title && (
        <p key={`${shown.id}-title`} class="k-cameo-title">
          {shown.title}
        </p>
      )}
      {shots.map((s) => (
        <img
          key={`${shown.id}-${s.side}`}
          class={`k-cameo-fig k-cameo-${s.side}${outward(s) ? ' k-cameo-flip' : ''}`}
          src={s.src}
          style={s.height ? { '--k-cameo-h': s.height } : undefined}
          alt=""
          decoding="async"
        />
      ))}
    </div>
  );
}
