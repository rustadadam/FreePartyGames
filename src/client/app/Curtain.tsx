// The stage curtain between Start and the game (phase `curtain`, docs/DESIGN.md "The curtain").
// Its two halves sweep shut, the game's name hangs on the valance, and the Prince welcomes
// everyone in front of it: the full welcome the room's first time with the game, a short welcome
// back after. The halves part a moment before the game begins, so the first screen is revealed.
// Phones show the curtain as a band on top and the game's How to play under it, to read meanwhile.
import { useEffect, useState } from 'preact/hooks';
import type { Curtain as CurtainState, Lobby } from '../../shared/types';
import { PRINCE_ART } from '../cast/prince';
import { Cameo, type CameoCue } from '../kit/Cameo';
import { HOST_DELAY_MS } from '../kit/moments';
import { useServerClock } from '../kit/hooks';
import { LazyRules } from './Lobby';
import { useGameModule } from './useGameModule';

/** How long before the game begins the halves start to part (matches --curtain-open in shell.css). */
export const CURTAIN_OPEN_MS = 1600;

export function Curtain({ lobby, curtain, kind }: { lobby: Lobby; curtain: CurtainState; kind: 'screen' | 'phone' }) {
  const clock = useServerClock();
  const game = lobby.games.find((g) => g.id === curtain.gameId);
  const { mod } = useGameModule(curtain.gameId);
  const [opening, setOpening] = useState(false);
  const [cameo, setCameo] = useState<CameoCue | null>(null);

  // Part the halves CURTAIN_OPEN_MS before the game begins (at once if that has passed).
  useEffect(() => {
    setOpening(false);
    const id = setTimeout(() => setOpening(true), Math.max(0, curtain.until - CURTAIN_OPEN_MS - clock.now()));
    return () => clearTimeout(id);
  }, [curtain.until]);

  // The Prince's opening, once the game's lines have loaded. Sounds play only on the audio device.
  useEffect(() => {
    if (!mod?.welcome) return;
    const id = setTimeout(() => {
      const cue = mod.welcome?.(curtain.first ? 'welcome' : 'back', { sure: true });
      if (cue && kind === 'screen') setCameo(cue);
    }, HOST_DELAY_MS);
    return () => clearTimeout(id);
  }, [mod, curtain.until]);

  const stage = (
    <div class={`curtain curtain-${kind}${opening ? ' is-opening' : ''}`} data-game={curtain.gameId} role="status">
      <div class="curtain-half curtain-left" aria-hidden="true" />
      <div class="curtain-half curtain-right" aria-hidden="true" />
      <div class="curtain-valance" aria-hidden="true" />
      <div class="curtain-bill">
        <span class="eyebrow">{curtain.first ? 'Tonight at court' : 'Once more at court'}</span>
        <h1 class="curtain-title">{game?.title ?? 'The next game'}</h1>
        <span class="curtain-note">{opening ? 'Places, everyone' : 'The Prince has a few words'}</span>
      </div>
      {kind === 'screen' && <Cameo cue={cameo} preload={PRINCE_ART} />}
    </div>
  );
  if (kind === 'screen') return stage;
  return (
    <div class="curtain-page">
      {stage}
      <section class="g-notice curtain-rules" data-game={curtain.gameId} aria-label="How to play">
        <span class="eyebrow">How to play</span>
        <LazyRules id={curtain.gameId} />
      </section>
    </div>
  );
}
