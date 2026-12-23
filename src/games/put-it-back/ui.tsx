// Put It Back UI. Motif: the painted coin. Every object is one, on the owner's paintings of King
// Mustard's court; a bet is a ring, a player is a pin.
//
// Phone: look (the picture only without a TV) → place (tap or drag, a ring, Set it down) → reveal
// (points; the picture too without a TV). TV: the picture at full height, with the timer, who is
// done, or the marker now landing beside it.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Check, Eye, MapPin, Target } from 'lucide-preact';
import {
  Avatar,
  DoneWall,
  LookUp,
  PointsNote,
  RoundDots,
  RulesSheet,
  Timer,
  playerOf,
  u,
  useDraft,
  useRevealStep,
  useServerClock,
  useServerNow,
  useSfxCount,
} from '../../client/kit';
import type { ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import type { HowSteps } from '../../client/kit';
import { hostPlayer, hostScreen } from '../../client/cast/withHost';
import { moment, useHost } from './cast';
import type { Lobby } from '../../shared/types';
// Type-only import from logic.ts: a value import would pull zod and the game logic into this chunk.
import type { PIBAction, PIBView } from './logic';
import { ART, Board, Coin, CoinIcon, CoinTray, Pin, RingMark, ZoomBoard, type Aim } from './board';
import { objectName } from './content';
import { DEFAULT_RING, RINGS, RING_IDS, type Point, type Ring } from './rules';
import { play } from './sfx';
import './ui.css';

type Send = (a: PIBAction) => void;

const PICTURE = 'The picture';

const here = (view: PIBView): string[] => view.players.filter((id) => !view.gone.includes(id));
const nameOf = (lobby: Lobby, id: string): string => playerOf(lobby, id)?.name ?? 'Someone';
const colorOf = (lobby: Lobby, id: string): string => playerOf(lobby, id)?.color ?? '#9aa5b1';

/** When the feast shows: the look's start, after the first round's welcome (introMs). */
const shownAt = (view: PIBView): number => (view.deadline ?? 0) - view.total + view.introMs;

/** The feast is on screen: always, except during the first round's welcome. */
function useFeastShown(view: PIBView): boolean {
  const now = useServerNow(200);
  return view.phase !== 'look' || view.introMs === 0 || now >= shownAt(view);
}

/** The look's timer, counting only the time the feast is on screen. */
const LookTimer = ({ view, size }: { view: PIBView; size?: 'l' }) => <Timer deadline={view.deadline} total={view.total - view.introMs} size={size} />;

/** Objects land with a clatter as the feast shows (never replayed to a late arrival). */
function useCues(view: PIBView): void {
  const clock = useServerClock();
  const shown = useFeastShown(view);
  useEffect(() => {
    if (view.phase !== 'look' || view.deadline === null || !shown) return;
    if (clock.now() - shownAt(view) < 1500) play('drop', { delay: 500 });
  }, [view.phase, view.round, shown]);
  useSfxCount(view.phase === 'place' ? view.locked.length : 0);
}

/** The marker now landing (-1 before the first), in step on every device, with its sound. */
function useLanding(view: PIBView): number {
  const clock = useServerClock();
  const step = useRevealStep(view.revealAt, view.stepMs, view.landings.length);
  useEffect(() => {
    const landing = view.landings[step];
    if (landing && clock.now() - (view.revealAt + step * view.stepMs) < 350) play(landing.pts ? 'catch' : 'miss');
  }, [step]);
  return step;
}

// ---------- on the picture ----------

/**
 * All the objects, as they stood. With a marker landing (`current`, its object's index) the ones
 * nobody held are cleared away and the other players' step back.
 */
function Objects({ view, current }: { view: PIBView; current?: number }) {
  return (
    <>
      {view.objects.map((o, i) =>
        current !== undefined && o.unwanted ? null : (
          <g key={i} transform={`translate(${o.x} ${o.y})`} class={`pib-thing${current !== undefined && i !== current ? ' is-other' : ''}`}>
            <g class="pib-land" style={{ animationDelay: `${i * 15}ms` }}>
              <Coin icon={o.icon} color={o.color} />
            </g>
          </g>
        ),
      )}
    </>
  );
}

/** With more markers than this, the earlier ones drop their lines: the board would be all string. */
const MAX_TRAILS = 8;

/** Markers so far: the latest large with its ring and line home, the earlier ones faint. */
function Landings({ view, lobby, step }: { view: PIBView; lobby: Lobby; step: number }) {
  const current = view.landings[step];
  const home = current && view.objects[current.t];
  return (
    <>
      {view.landings.slice(0, Math.max(0, step)).map((l) => {
        const o = view.objects[l.t];
        return (
          <g key={l.id} class="pib-past">
            {view.landings.length <= MAX_TRAILS && <line class="pib-line-light" x1={l.x} y1={l.y} x2={o.x} y2={o.y} />}
            <Pin x={l.x} y={l.y} name={nameOf(lobby, l.id)} color={colorOf(lobby, l.id)} small />
          </g>
        );
      })}
      {current && home && (
        <g key={current.id} class={`pib-now${current.pts ? '' : ' is-miss'}`}>
          <RingMark x={current.x} y={current.y} radius={RINGS[current.ring].radius} />
          <line class="pib-line-dark" x1={current.x} y1={current.y} x2={home.x} y2={home.y} />
          <line class="pib-line-light" x1={current.x} y1={current.y} x2={home.x} y2={home.y} />
          <g transform={`translate(${home.x} ${home.y})`}>
            <circle class="pib-halo" r={50} />
            <Coin icon={home.icon} color={home.color} />
          </g>
          <Pin x={current.x} y={current.y} name={nameOf(lobby, current.id)} color={colorOf(lobby, current.id)} />
        </g>
      )}
    </>
  );
}

/** Your own marker: the object set down where you think it was, inside your ring. */
function Marked({ marker, object }: { marker: Point & { ring: Ring }; object: NonNullable<NonNullable<PIBView['you']>['object']> }) {
  return (
    <g class="pib-mine">
      <RingMark x={marker.x} y={marker.y} radius={RINGS[marker.ring].radius} />
      <g transform={`translate(${marker.x} ${marker.y})`}>
        <g class="pib-land">
          <Coin icon={object.icon} color={object.color} />
        </g>
      </g>
    </g>
  );
}

// ---------- shared bits ----------

function Rounds({ view }: { view: PIBView }) {
  return (
    <span class="pib-rounds">
      <RoundDots round={view.round} rounds={view.rounds} />
      {view.mult > 1 && (
        <b class="pib-double" role="img" aria-label="Points are doubled">
          ×{view.mult}
        </b>
      )}
    </span>
  );
}

// ---------- phone ----------

/** No TV: the phone is where everyone studies the picture. */
function LookPhone({ view }: { view: PIBView }) {
  const shown = useFeastShown(view);
  return (
    <section class="pib-phone g-fill">
      <header class="pib-top">
        <div class="pib-what">
          <Rounds view={view} />
          <p class="pib-ask">{shown ? 'Remember it all' : 'Gather round...'}</p>
        </div>
        {shown && <LookTimer view={view} />}
      </header>
      <ZoomBoard background={view.background} label={PICTURE}>
        {shown && <Objects view={view} />}
      </ZoomBoard>
    </section>
  );
}

function RingPicker({ ring, mult, onPick }: { ring: Ring; mult: number; onPick(r: Ring): void }) {
  return (
    <div class="pib-rings" role="radiogroup" aria-label="Ring size">
      {RING_IDS.map((id) => (
        <button
          key={id}
          type="button"
          role="radio"
          class="pib-ring-opt"
          aria-checked={ring === id}
          aria-label={`${id} ring, ${RINGS[id].points * mult} points`}
          onClick={() => onPick(id)}
        >
          <svg viewBox="-22 -22 44 44" aria-hidden="true">
            <circle r={(RINGS[id].radius / RINGS.wide.radius) * 20} />
          </svg>
          <b>{RINGS[id].points * mult}</b>
        </button>
      ))}
    </div>
  );
}

function PlacePhone({ view, send, lobby }: { view: PIBView; send: Send; lobby: Lobby }) {
  const you = view.you!;
  const object = you.object!;
  // A drafted marker comes back after a reload.
  const [spot, setSpot] = useState<Point | null>(you.marker ? { x: you.marker.x, y: you.marker.y } : null);
  const [ring, setRing] = useState<Ring>(you.marker?.ring ?? DEFAULT_RING);
  const aim = useRef<Aim>(null);
  const marker = you.locked ? you.marker : spot && { ...spot, ring };
  useDraft(spot ? { ...spot, ring } : null, (m) => m && send({ type: 'draft', round: view.round, ...m }), {
    deadline: view.deadline,
    enabled: !you.locked,
  });
  return (
    <section class="pib-phone g-fill">
      <header class="pib-top">
        <CoinIcon icon={object.icon} color={object.color} size="48px" />
        <div class="pib-what">
          {/* With a TV the rounds show there. */}
          {!lobby.screenConnected && <Rounds view={view} />}
          <span class="pib-lead">Where was the</span>
          <p class="pib-ask" data-must-see="">
            {objectName(object)}?
          </p>
        </div>
        <Timer deadline={view.deadline} total={view.total} />
      </header>
      <ZoomBoard background={view.background} label={`${PICTURE}. Tap or drag to where it was.`} marker={marker} aim={aim} onSpot={you.locked ? undefined : setSpot}>
        {marker && <Marked marker={marker} object={object} />}
      </ZoomBoard>
      <div class="pib-controls">
        {you.locked ? (
          <>
            <p class="pib-set" role="status" data-must-see="">
              <Check size={64} strokeWidth={3.5} role="img" aria-label="Set down" />
            </p>
            {!lobby.screenConnected && <DoneWall lobby={lobby} ids={here(view)} done={view.locked} size="28px" />}
          </>
        ) : (
          <>
            <RingPicker ring={ring} mult={view.mult} onPick={setRing} />
            {spot ? (
              <button
                key="set"
                type="button"
                class="btn btn-primary btn-block"
                data-must-see=""
                onClick={() => send({ type: 'place', round: view.round, ...spot, ring })}
              >
                Set it down
              </button>
            ) : (
              <CoinTray key="tray" icon={object.icon} color={object.color} aim={aim} onSpot={setSpot} />
            )}
          </>
        )}
      </div>
    </section>
  );
}

/** With a TV: watch it there; your points appear once your own marker has landed. */
function RevealWatch({ view, lobby, me }: { view: PIBView; lobby: Lobby; me: string }) {
  const step = useLanding(view);
  const mine = view.landings.findIndex((l) => l.id === me);
  const landed = step >= (mine < 0 ? view.landings.length - 1 : mine);
  return (
    <section class="pib-phone pib-watch g-fill">
      <LookUp lobby={lobby} words="Watch the picture" />
      <div class="pib-earned">{landed && <PointsNote lines={view.you?.earned ?? []} />}</div>
    </section>
  );
}

/** No TV: the reveal plays on the phone. */
function RevealPhone({ view, lobby, me }: { view: PIBView; lobby: Lobby; me: string }) {
  const step = useLanding(view);
  const current = view.landings[step];
  const mine = view.landings.findIndex((l) => l.id === me);
  const landed = step >= (mine < 0 ? view.landings.length - 1 : mine);
  return (
    <section class="pib-phone g-fill">
      <header class="pib-top">
        <div class="pib-what">
          <Rounds view={view} />
          <p class="pib-ask" aria-live="polite">
            {current ? nameOf(lobby, current.id) : view.landings.length ? 'Here it all was' : 'Nothing set down'}
          </p>
        </div>
        {current && <strong class={`pib-pts${current.pts ? '' : ' is-miss'}`}>{current.pts ? `+${current.pts}` : 'Miss'}</strong>}
      </header>
      <ZoomBoard background={view.background} label={PICTURE}>
        <Objects view={view} current={current?.t} />
        <Landings view={view} lobby={lobby} step={step} />
      </ZoomBoard>
      <div class="pib-controls pib-earned">{landed && <PointsNote lines={view.you?.earned ?? []} />}</div>
    </section>
  );
}

function Player({ view, send, lobby, me }: PlayerProps<PIBView, PIBAction>) {
  useCues(view);
  const tv = lobby.screenConnected;
  // Phones watching the TV fetch the picture ahead of their own turn with it.
  const art = ART[view.background];
  useEffect(() => {
    if (art) new Image().src = art;
  }, [art]);

  if (view.phase === 'look') return tv ? <LookUp lobby={lobby} words="Watch the picture" /> : <LookPhone view={view} />;
  // Keyed by round: a new round starts zoomed out, with no marker.
  if (view.phase === 'place' && view.you?.object) return <PlacePhone key={view.round} view={view} send={send} lobby={lobby} />;
  if (view.phase === 'reveal') {
    return tv ? <RevealWatch key={view.round} view={view} lobby={lobby} me={me} /> : <RevealPhone key={view.round} view={view} lobby={lobby} me={me} />;
  }
  return null; // 'done': the shell's podium takes over
}

// ---------- TV ----------

/** Smaller punches as the room fills, so the wall stays beside the picture. */
const wallSize = (n: number): string => u(n > 20 ? 4.4 : n > 12 ? 5.4 : 7.5);

/** Beside the picture at the reveal: only the marker now landing. */
function LandingCard({ view, lobby, step }: { view: PIBView; lobby: Lobby; step: number }) {
  const landing = view.landings[step];
  if (!landing) return <p class="pib-call">{view.landings.length ? 'Here it all was' : 'Nothing was set down'}</p>;
  const object = view.objects[landing.t];
  return (
    <div key={landing.id} class="pib-card" aria-live="polite">
      <Avatar name={nameOf(lobby, landing.id)} color={colorOf(lobby, landing.id)} size={u(9)} />
      <p class="pib-card-name">{nameOf(lobby, landing.id)}</p>
      <p class="pib-card-thing">
        <CoinIcon icon={object.icon} color={object.color} size={u(6)} />
        <span>{objectName(object)}</span>
      </p>
      <p class={`pib-pts${landing.pts ? '' : ' is-miss'}`}>{landing.pts ? `+${landing.pts}` : 'Miss'}</p>
      {landing.dead && <p class="pib-dead">Dead on!</p>}
    </div>
  );
}

function RevealScreen({ view, lobby }: { view: PIBView; lobby: Lobby }) {
  const step = useLanding(view);
  return (
    <section class="pib-screen">
      <div class="pib-stage">
        <Board background={view.background} label={PICTURE}>
          <Objects view={view} current={view.landings[step]?.t} />
          <Landings view={view} lobby={lobby} step={step} />
        </Board>
      </div>
      <aside class="pib-side">
        <Rounds view={view} />
        <LandingCard view={view} lobby={lobby} step={step} />
      </aside>
    </section>
  );
}

function Screen({ view, lobby }: ScreenProps<PIBView>) {
  useCues(view);
  const shown = useFeastShown(view);
  if (view.phase === 'reveal') return <RevealScreen key={view.round} view={view} lobby={lobby} />;
  if (view.phase === 'done') return null;
  const placing = view.phase === 'place';
  return (
    <section class="pib-screen">
      <div class="pib-stage">
        <Board background={view.background} label={PICTURE}>
          {!placing && shown && <Objects key={view.round} view={view} />}
        </Board>
      </div>
      <aside class="pib-side">
        <Rounds view={view} />
        {placing ? <Timer deadline={view.deadline} total={view.total} size="l" /> : shown && <LookTimer view={view} size="l" />}
        <p class="pib-call">{placing ? 'Put it back!' : shown ? 'Remember it all' : 'Gather round...'}</p>
        {placing && <DoneWall lobby={lobby} ids={here(view)} done={view.locked} size={wallSize(view.players.length)} />}
      </aside>
    </section>
  );
}

const steps: HowSteps = [
  { icon: Eye, text: 'Look at the picture and remember it.' },
  { icon: MapPin, text: 'Tap where your object was.' },
  { icon: Target, text: 'Pick a ring. Smaller wins more points.' },
];

/** What to do right now, per phase (ClientGameModule.now): the same words for everyone. */
const NOW: Record<PIBView['phase'], string | null> = {
  look: 'Study the picture and remember where everything is.',
  place: 'Tap where your object was, choose a ring, and set it down.',
  reveal: 'See where everything was, and whose ring caught it.',
  done: null,
};
const now = (view: PIBView) => NOW[view.phase];

function Rules() {
  return (
    <RulesSheet
      story="The grand feast has gone quite wrong! Goblets have wandered, the royal key is under a pie, and the Queen is on her way. Take a good long look at the hall, then help me put everything back before she arrives, and King Mustard need never know."
      how={[
        'Study the picture. Everything on it is about to be swept away.',
        'Your phone hands you one object. Drag it to where it was, or just tap there. The magnifier zooms in.',
        'Pick your ring, small for a bold bet or wide to be safe, and Set it down.',
        'Stuck? Ask the room. They might even tell the truth.',
      ]}
      scoring={[
        'The true spot inside your ring: small 5, medium 3, wide 1.',
        'Dead on the spot: 2 more.',
        'The last round counts double.',
      ]}
      note="Out of time? A marker you placed but did not set down counts with the wide ring."
    />
  );
}

export default { Player: hostPlayer(Player, useHost), Screen: hostScreen(Screen, useHost), Rules, steps, now, welcome: moment } satisfies ClientGameModule;
