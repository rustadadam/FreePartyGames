// The stage curtain between Start and the game (phase `curtain`, docs/DESIGN.md "The curtain").
// Its two halves sweep shut, the game's name hangs on the valance, and the Prince welcomes
// everyone in front of it: the full welcome the room's first time with the game, a short welcome
// back after. The halves part a moment before the game begins, so the first screen is revealed.
// Phones show the curtain as a band on top and the game's How to play under it, to read meanwhile.
// The room's first time with a game the curtain stays shut: the TV puts the three steps under the
// title, and the host's devices get a Start button once the Prince has had his time.
import { useEffect, useState } from 'preact/hooks';
import { CURTAIN_OPEN_MS } from '../../shared/limits';
import type { Curtain as CurtainState, Lobby } from '../../shared/types';
import { PRINCE_ART } from '../cast/prince';
import { Cameo, type CameoCue } from '../kit/Cameo';
import { HowStepsList } from '../kit/HowSteps';
import { HOST_DELAY_MS } from '../kit/moments';
import { useServerClock } from '../kit/hooks';
import type { RoomClient } from '../net/room';
import { HowToPlay } from './HowToPlay';
import { useGameModule } from './useGameModule';

/** The stage curtain's cloth: two halves and the valance over them (also the TV's pause). */
export function Drapes() {
  return (
    <>
      <div class="curtain-half curtain-left" aria-hidden="true" />
      <div class="curtain-half curtain-right" aria-hidden="true" />
      <div class="curtain-valance" aria-hidden="true" />
    </>
  );
}

/** The button appears this long after Start counts, so a clock that runs a little ahead never offers a dead one. */
const START_SLACK_MS = 200;
/** A tap takes the button away; it is offered again if the curtain still waits after this long. */
const START_RETRY_MS = 1500;

/**
 * The host's Start on a waiting curtain: what a tap does while the button should show, else null.
 * It shows from the moment Start counts, which parts the halves CURTAIN_OPEN_MS later, so the game
 * never begins before `curtain.until`.
 */
export function useCurtainStart(client: RoomClient, curtain: CurtainState | null): (() => void) | null {
  const clock = useServerClock();
  const waiting = curtain && curtain.opensAt === null ? curtain.until : null;
  const [ready, setReady] = useState<number | null>(null);
  const [tapped, setTapped] = useState(false);
  useEffect(() => {
    if (waiting === null) return;
    return clock.at(waiting - CURTAIN_OPEN_MS + START_SLACK_MS, () => setReady(waiting));
  }, [waiting, clock]);
  useEffect(() => {
    if (!tapped) return;
    const id = setTimeout(() => setTapped(false), START_RETRY_MS);
    return () => clearTimeout(id);
  }, [tapped]);
  if (waiting === null || ready !== waiting || tapped) return null;
  return () => {
    setTapped(true);
    client.host({ type: 'start' });
  };
}

export function CurtainStart({ onStart, class: cls = '' }: { onStart: () => void; class?: string }) {
  return (
    <button type="button" class={`btn btn-primary${cls}`} data-must-see="" onClick={onStart}>
      Start
    </button>
  );
}

export function Curtain({
  client,
  lobby,
  curtain,
  kind,
}: {
  client: RoomClient;
  lobby: Lobby;
  curtain: CurtainState;
  kind: 'screen' | 'phone';
}) {
  const clock = useServerClock();
  const game = lobby.games.find((g) => g.id === curtain.gameId);
  const { mod } = useGameModule(curtain.gameId);
  const [opening, setOpening] = useState(false);
  const [cameo, setCameo] = useState<CameoCue | null>(null);
  const start = useCurtainStart(client, curtain);
  // The TV's first curtain carries the steps (a phone shows How to play under its band instead).
  const teach = kind === 'screen' && curtain.first;

  // Part the halves CURTAIN_OPEN_MS (--curtain-open in shell.css) before the game begins, at once
  // if that has passed. A curtain waiting for the host's Start stays shut.
  useEffect(() => {
    setOpening(false);
    if (curtain.opensAt === null) return;
    return clock.at(curtain.opensAt - CURTAIN_OPEN_MS, () => setOpening(true));
  }, [curtain.opensAt]);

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
      <Drapes />
      <div class={`curtain-bill${teach ? ' is-teaching' : ''}`}>
        <span class="eyebrow">{curtain.first ? 'Tonight at court' : 'Once more at court'}</span>
        <h1 class="curtain-title">{game?.title ?? 'The next game'}</h1>
        {!curtain.first && <span class="curtain-note">{opening ? 'Places, everyone' : 'The Prince has a few words'}</span>}
        {teach && mod && <HowStepsList steps={mod.steps} size="l" />}
        {/* The button's room is kept from the start, so nothing moves when it appears. */}
        {teach && client.isHost && <div class="curtain-go">{start && <CurtainStart onStart={start} />}</div>}
      </div>
      {kind === 'screen' && <Cameo cue={cameo} preload={PRINCE_ART} />}
    </div>
  );
  if (kind === 'screen') return stage;
  return (
    <div class="curtain-page">
      {stage}
      <section class="curtain-rules" aria-label="How to play">
        <HowToPlay id={curtain.gameId} />
      </section>
    </div>
  );
}
