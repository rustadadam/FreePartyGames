// Tap Duel UI: the reference for game-builders. Everything comes from the kit
// (src/client/kit, documented in docs/DESIGN.md) and the g-* layout helpers.
// Pattern to copy:
//   - Player: one primary action, big and thumb-reachable; status from the view only.
//   - Screen: the same state, couch-sized (the shell already sets --u-based type tokens; use u(n) for your own sizes).
//   - Names and colors come from `lobby` via PlayerChip / playerOf; views carry ids.
//   - Theming is automatic: the shell wraps you in data-game="<id>" (tokens.css).
import { Hourglass, Pointer, Trophy } from 'lucide-preact';
import { PlayerChip, RevealStage, RoundDots, Timer, playerOf, u } from '../../client/kit';
import type { ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import type { HowSteps } from '../../client/kit';
import type { Lobby } from '../../shared/types';
// Type-only import from logic.ts: a value import would pull zod and the game logic into this chunk.
import type { TapAction, TapView } from './logic';
import './ui.css';

function headline(view: TapView, lobby: Lobby): string {
  if (view.phase === 'wait') return 'Hold steady…';
  if (view.phase === 'go') return 'TAP!';
  if (view.phase === 'reveal') return view.winner ? `${playerOf(lobby, view.winner)?.name ?? 'Someone'} took the point!` : 'Too slow, my friends!';
  return 'All finished!';
}

function RoundBar({ view }: { view: TapView }) {
  return (
    <div class="g-spread">
      <RoundDots round={view.round} rounds={view.rounds} />
      <Timer deadline={view.goDeadline} total={5000} urgentAt={2} />
    </div>
  );
}

function Scoreboard({ view, lobby, me, size }: { view: TapView; lobby: Lobby; me?: string; size?: string }) {
  const ids = Object.keys(view.scores).sort((a, b) => view.scores[b] - view.scores[a]);
  return (
    <RevealStage
      items={ids.map((id) => (
        <PlayerChip key={id} lobby={lobby} id={id} you={id === me} trailing={view.scores[id]} size={size} />
      ))}
      interval={120}
    />
  );
}

function Player({ view, send, lobby, me }: PlayerProps<TapView, TapAction>) {
  const locked = !!view.you?.lockedOut;
  const live = view.phase === 'wait' || view.phase === 'go';
  const label = locked
    ? 'Too eager!'
    : view.phase === 'go'
      ? 'TAP!'
      : view.phase === 'wait'
        ? 'Hold steady…'
        : view.winner === me
          ? 'You got it!'
          : headline(view, lobby);
  return (
    <section class="g-stack">
      <RoundBar view={view} />
      <button
        type="button"
        class={`g-hit tap-hit tap-${locked ? 'locked' : view.phase}`}
        disabled={locked || !live}
        onPointerDown={(e) => {
          // pointerdown, not click: every millisecond counts in a reaction game
          e.preventDefault();
          send({ type: 'tap' });
        }}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && send({ type: 'tap' })}
      >
        {label}
      </button>
      {view.phase === 'wait' && !locked && <p class="g-muted">Tap the moment it turns gold—not a beat sooner.</p>}
      {view.phase === 'done' && <Scoreboard view={view} lobby={lobby} me={me} />}
    </section>
  );
}

function Screen({ view, lobby }: ScreenProps<TapView>) {
  return (
    <section class="g-stack tap-screen">
      <RoundBar view={view} />
      <div class="g-center tap-call">
        <p key={view.phase} class={`g-call tap-call-${view.phase}`}>
          {headline(view, lobby)}
        </p>
        {view.phase === 'wait' && <p class="g-muted">Jump the gun and you kindly sit this round out.</p>}
      </div>
      <Scoreboard view={view} lobby={lobby} size={u(5)} />
    </section>
  );
}

const steps: HowSteps = [
  { icon: Hourglass, text: 'Wait for the word TAP.' },
  { icon: Pointer, text: 'Tap as fast as you can.' },
  { icon: Trophy, text: 'First tap wins. Too early, you’re out.' },
];

/** What to do right now, per phase (ClientGameModule.now): the same words for everyone. */
const NOW: Record<TapView['phase'], string | null> = {
  wait: 'Wait for TAP. Tap too soon and you are out for this round.',
  go: 'Tap! The first tap wins the point.',
  reveal: 'See who took the point.',
  done: null,
};
const now = (view: TapView) => NOW[view.phase];

function Rules() {
  return <p>When the screen calls TAP, be the first to tap! Jump the gun and you kindly sit the round out.</p>;
}

export default { Player, Screen, Rules, steps, now } satisfies ClientGameModule;
