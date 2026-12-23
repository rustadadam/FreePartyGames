// How to play, the one way the shell shows a game's rules: its three steps first, and the full
// text (the game's own Rules) only when asked for. The Next up card, the curtain on a phone, the
// info sheet and the pause page all draw this (docs/DESIGN.md, How to play). In play the info
// sheet leads with what to do right now (the game's `now`), and the steps wait with the full text.
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { ChevronDown, Info, X } from 'lucide-preact';
import type { Lobby } from '../../shared/types';
import { HowStepsList, type HowStepsListProps } from '../kit/HowSteps';
import { useGameModule } from './useGameModule';

export function HowToPlay({
  id,
  size,
  tuck,
}: {
  id: string;
  size?: HowStepsListProps['size'];
  /** The steps wait behind "Full rules" too. */
  tuck?: boolean;
}) {
  const { mod } = useGameModule(id);
  // Which game's full text is unfolded, so another game's page starts folded again.
  const [full, setFull] = useState<string | null>(null);
  const panel = useId();
  if (!mod) return null;
  const Rules = mod.Rules;
  const open = full === id;
  const steps = <HowStepsList steps={mod.steps} size={size} />;
  return (
    <div class="howto" data-game={id}>
      {!tuck && steps}
      <button type="button" class="howto-more" aria-expanded={open} aria-controls={panel} onClick={() => setFull(open ? null : id)}>
        Full rules
        <ChevronDown class="howto-chevron" aria-hidden="true" strokeWidth={2.5} />
      </button>
      {open && (
        <div class="howto-full" id={panel}>
          {tuck && steps}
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
 * The info button beside the gear and the sheet it opens over the page, which stays mounted
 * underneath and carries on: reading pauses nothing. `button` goes with the header's tools, `sheet`
 * anywhere in the view. Both are null when `show` is false or there is no game to explain. `view`
 * is this device's live view of that game while it is being played, else null.
 */
export function useHowToSheet(game: Named | undefined, show: boolean, phase: Lobby['phase'], view: unknown) {
  const [open, setOpen] = useState(false);
  const available = show && !!game;
  // A new page (another phase or game, or one without the button) never keeps the old sheet over it.
  useEffect(() => setOpen(false), [phase, available, game?.id]);
  return {
    button: available ? (
      <button type="button" class="tool-btn" aria-label="How to play" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Info aria-hidden="true" strokeWidth={2.25} />
      </button>
    ) : null,
    sheet: available && open ? <HowToSheet game={game!} view={view} onClose={() => setOpen(false)} /> : null,
  };
}

/** A modal <dialog>: the browser keeps focus and taps inside it, and closes it on Escape. */
function HowToSheet({ game, view, onClose }: { game: Named; view: unknown; onClose(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const title = useId();
  const { mod } = useGameModule(game.id);
  const line = view == null ? null : (mod?.now(view) ?? null);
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
        <header class={`howto-head${line ? ' is-now' : ''}`}>
          {line ? (
            <span class="eyebrow">Right now</span>
          ) : (
            <div>
              <span class="eyebrow">How to play</span>
              <h2 id={title}>{game.title}</h2>
            </div>
          )}
          <button type="button" class="tool-btn" aria-label="Close" onClick={close}>
            <X aria-hidden="true" strokeWidth={2.25} />
          </button>
        </header>
        {line && (
          <p class="howto-now" id={title}>
            {line}
          </p>
        )}
        <HowToPlay id={game.id} tuck={!!line} />
      </div>
    </dialog>
  );
}
