// A character popping up from the bottom edge of the TV stage for a moment (the Prince cheering,
// the King stumbling in), like a puppet over the edge of a theatre. One cue shows one to two
// figures, one per side; a newer cue replaces the one on screen. Only transform and opacity
// animate, the images are decoded up front (`preload`), and it never takes taps.
//
//   const [cameo, setCameo] = useState<CameoCue | null>(null);
//   setCameo({ id: ++n, shots: [{ src: princeLaugh, side: 'right', alt: 'The Prince laughs' }], holdMs: 1800 });
//   <Cameo cue={cameo} preload={Object.values(ART)} />
//
// TV only: put it inside a game's Screen. The shell's stage is its positioning box.
import { useEffect, useState } from 'preact/hooks';

export interface CameoShot {
  src: string;
  side: 'left' | 'right';
  /** What the figure is doing, for screen readers ("The Prince gasps"). */
  alt: string;
}

export interface CameoCue {
  /** Bump for every new cue, even with the same shots, so it plays again. */
  id: number;
  shots: readonly CameoShot[];
  /** How long it stays up, rise and fall included. Default 1800. */
  holdMs?: number;
}

export interface CameoProps {
  cue: CameoCue | null;
  /** Every image the game may show, decoded once on mount so a cue never waits on the network. */
  preload?: readonly string[];
}

const RISE_MS = 380;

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
    const id = setTimeout(() => setShown((s) => (s === cue ? null : s)), cue.holdMs ?? 1800);
    return () => clearTimeout(id);
  }, [cue?.id]);

  if (!shown) return null;
  const hold = shown.holdMs ?? 1800;
  return (
    <div class="k-cameo" aria-live="polite" style={{ '--cameo-hold': `${hold}ms`, '--cameo-rise': `${RISE_MS}ms` }}>
      {shown.shots.map((s) => (
        <img key={`${shown.id}-${s.side}`} class={`k-cameo-fig k-cameo-${s.side}`} src={s.src} alt={s.alt} decoding="async" />
      ))}
    </div>
  );
}
