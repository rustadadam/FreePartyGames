// How to play, the one way the shell shows a game's rules: its three steps first, and the full
// text (the game's own Rules) only when asked for. The Next up card, the curtain on a phone, the
// "?" sheet and the pause page all draw this (docs/DESIGN.md, How to play).
import { useId, useState } from 'preact/hooks';
import { ChevronDown } from 'lucide-preact';
import { HowStepsList, type HowStepsListProps } from '../kit/HowSteps';
import { useGameModule } from './useGameModule';

export function HowToPlay({ id, size }: { id: string; size?: HowStepsListProps['size'] }) {
  const { mod } = useGameModule(id);
  // Which game's full text is unfolded, so another game's page starts folded again.
  const [full, setFull] = useState<string | null>(null);
  const panel = useId();
  if (!mod) return null;
  const Rules = mod.Rules;
  const open = full === id;
  return (
    <div class="howto" data-game={id}>
      <HowStepsList steps={mod.steps} size={size} />
      <button type="button" class="howto-more" aria-expanded={open} aria-controls={panel} onClick={() => setFull(open ? null : id)}>
        Full rules
        <ChevronDown class="howto-chevron" aria-hidden="true" strokeWidth={2.5} />
      </button>
      {open && (
        <div class="howto-full" id={panel}>
          <Rules />
        </div>
      )}
    </div>
  );
}
