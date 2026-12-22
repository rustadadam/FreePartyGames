// The host's pause (lobby.pause, docs/DESIGN.md "Pause"): the button beside the gear, the opaque
// page phones lay over their game, and the curtain the TV draws over the board. The game stays
// mounted and inert underneath (GameStage), so nothing typed or drawn is lost.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Pause as PauseIcon, Play } from 'lucide-preact';
import { HowStepsList } from '../kit/HowSteps';
import type { RoomClient } from '../net/room';
import { Drapes } from './Curtain';
import { HowToPlay } from './HowToPlay';
import { useGameModule } from './useGameModule';

/** How long the TV's pause curtain takes to part (--curtain-open on .curtain-pause). */
const PART_MS = 500;

export function PauseButton({ client }: { client: RoomClient }) {
  return (
    <button type="button" class="tool-btn" aria-label="Pause" onClick={() => client.host({ type: 'pause' })}>
      <PauseIcon aria-hidden="true" strokeWidth={2.25} />
    </button>
  );
}

function ResumeButton({ client, class: cls = '' }: { client: RoomClient; class?: string }) {
  return (
    <button type="button" class={`btn btn-primary${cls}`} data-must-see="" onClick={() => client.host({ type: 'resume' })}>
      <Play class="btn-icon" aria-hidden="true" strokeWidth={2.25} />
      Resume
    </button>
  );
}

/** A phone while paused, under the header: the gear above it still works. */
export function PausedPage({ client, gameId }: { client: RoomClient; gameId: string }) {
  return (
    <section class="paused-page" aria-label="Paused">
      <div class="paused-body">
        <div class="paused-head">
          <PauseIcon class="paused-mark" aria-hidden="true" strokeWidth={1.75} />
          <h1 class="paused-title">Paused</h1>
        </div>
        <HowToPlay id={gameId} />
      </div>
      {client.isHost && (
        <div class="dock">
          <ResumeButton client={client} class=" btn-block" />
        </div>
      )}
    </section>
  );
}

/** The TV's board is hidden while paused (nobody gets to study it); the curtain parts on resume. */
export function PauseCurtain({ client, gameId, paused }: { client: RoomClient; gameId: string; paused: boolean }) {
  const { mod } = useGameModule(gameId);
  const [shown, setShown] = useState(paused);
  // A TV that loads into a paused game hangs the curtain already shut.
  const hung = useRef(paused);
  if (!paused) hung.current = false;

  useEffect(() => {
    if (paused) return setShown(true);
    const t = setTimeout(() => setShown(false), PART_MS);
    return () => clearTimeout(t);
  }, [paused]);

  if (!paused && !shown) return null;
  return (
    <div class={`curtain curtain-screen curtain-pause${hung.current ? ' is-hung' : ''}${paused ? '' : ' is-opening'}`} data-game={gameId} role="status">
      <Drapes />
      <div class="curtain-bill">
        <h1 class="curtain-title">Paused</h1>
        {mod && <HowStepsList steps={mod.steps} size="l" />}
        {client.isHost && <ResumeButton client={client} />}
      </div>
    </div>
  );
}
