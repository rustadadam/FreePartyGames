// A game in three steps: the short version of its Rules, small enough to read while the curtain is
// down. A big symbol and one short line per step, on gilt rules (docs/DESIGN.md, Kit).
import type { LucideIcon } from 'lucide-preact';

export interface HowStep {
  icon: LucideIcon;
  /** One plain line of at most 8 words: what you do. */
  text: string;
}

/** Exactly three, in play order. The third usually says how you win. */
export type HowSteps = readonly [HowStep, HowStep, HowStep];

export interface HowStepsListProps {
  steps: HowSteps;
  /** `l` where the steps are the main thing on the page. */
  size?: 'm' | 'l';
}

export function HowStepsList({ steps, size = 'm' }: HowStepsListProps) {
  return (
    <ol class={`k-steps k-steps-${size}`}>
      {steps.map(({ icon: Icon, text }) => (
        <li key={text} class="k-steps-row">
          <span class="k-steps-icon" aria-hidden="true">
            <Icon strokeWidth={1.75} />
          </span>
          <span>{text}</span>
        </li>
      ))}
    </ol>
  );
}
