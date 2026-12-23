// How to play, the one way the shell shows a game's rules: its three steps first, and the full
// text (the game's own Rules) only when asked for. The Next up card, the curtain on a phone, the
// "?" sheet and the pause page all draw this (docs/DESIGN.md, How to play).
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { ChevronDown, X } from 'lucide-preact';
import type { Lobby } from '../../shared/types';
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

interface Named {
  id: string;
  title: string;
}

/**
 * The "?" beside the gear and the sheet it opens over the page, which stays mounted underneath and
 * carries on: reading the rules pauses nothing. `button` goes with the header's tools, `sheet`
 * anywhere in the view. Both are null when `show` is false or there is no game to explain.
 */
export function useHowToSheet(game: Named | undefined, show: boolean, phase: Lobby['phase']) {
  const [open, setOpen] = useState(false);
  const available = show && !!game;
  // A new page (another phase or game, or one without a "?") never keeps the old sheet over it.
  useEffect(() => setOpen(false), [phase, available, game?.id]);
  return {
    button: available ? (
      <button type="button" class="tool-btn" aria-label="How to play" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        ?
      </button>
    ) : null,
    sheet: available && open ? <HowToSheet game={game!} onClose={() => setOpen(false)} /> : null,
  };
}

/** A modal <dialog>: the browser keeps focus and taps inside it, and closes it on Escape. */
function HowToSheet({ game, onClose }: { game: Named; onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  useLayoutEffect(() => ref.current?.showModal(), []);
  const close = () => ref.current?.close();
  return (
    <dialog
      ref={ref}
      class="howto-sheet"
      data-game={game.id}
      aria-labelledby={title}
      onClose={onClose}
      // The dialog itself is only hit by a tap on its backdrop: its body covers it.
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <div class="howto-sheet-body">
        <header class="howto-head">
          <div>
            <span class="eyebrow">How to play</span>
            <h2 id={title}>{game.title}</h2>
          </div>
          <button type="button" class="tool-btn" aria-label="Close" onClick={close}>
            <X aria-hidden="true" strokeWidth={2.25} />
          </button>
        </header>
        <HowToPlay id={game.id} />
      </div>
    </dialog>
  );
}
