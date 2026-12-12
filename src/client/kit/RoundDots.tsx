// Where we are in the game: one dot per round. Past rounds are small filled dots, the current
// one is a larger dot in the accent, rounds to come are hollow rings. Replaces "Round 2 of 5".
import type { JSX } from 'preact';

export interface RoundDotsProps {
  /** The current round, 1-based. */
  round: number;
  /** How many rounds in all. */
  rounds: number;
  /** Dot size (CSS length). Default 0.7em, so it follows the text it sits in. */
  size?: string;
  /** What a step is called, for screen readers ("Round 2 of 5"). Default "Round". */
  noun?: string;
  class?: string;
}

export function RoundDots({ round, rounds, size, noun = 'Round', class: cls }: RoundDotsProps) {
  const total = Math.max(1, Math.floor(rounds));
  const now = Math.min(Math.max(1, Math.floor(round)), total);
  const style = size ? ({ '--dot': size } as JSX.CSSProperties) : undefined;
  return (
    <span class={`k-rounds${cls ? ` ${cls}` : ''}`} style={style} role="img" aria-label={`${noun} ${now} of ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} class={`k-round${i + 1 < now ? ' is-past' : i + 1 === now ? ' is-now' : ''}`} />
      ))}
    </span>
  );
}
