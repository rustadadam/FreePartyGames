// "Look at the screen": one big TV glyph and at most three words, for the phone while the TV
// shows the thing (a reveal, a song, a tally). Without a TV the glyph would point at nothing, so
// it hides and only the words stay.
import { Tv } from 'lucide-preact';
import type { Lobby } from '../../shared/types';

export interface LookUpProps {
  lobby: Lobby;
  /** At most three words ("Watch the strips"). Optional: the glyph alone also works. */
  words?: string;
  /** A small line over the words: the game's name, for someone watching it. */
  eyebrow?: string;
  class?: string;
}

export function LookUp({ lobby, words, eyebrow, class: cls }: LookUpProps) {
  const tv = lobby.mode === 'screen' && lobby.screenConnected;
  return (
    <section class={`k-lookup${cls ? ` ${cls}` : ''}`} role="status">
      {tv && <Tv class="k-lookup-tv" aria-hidden="true" strokeWidth={1.5} />}
      {words ? (
        <p class="k-lookup-words">
          {eyebrow && <span class="eyebrow k-lookup-eyebrow">{eyebrow}</span>}
          {words}
        </p>
      ) : (
        <span class="sr-only">Look at the TV</span>
      )}
    </section>
  );
}
