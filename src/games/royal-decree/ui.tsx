// Royal Decree UI. On the holder's phone the whole page is the gesture pad; the TV shows who
// holds a sceptre, what they are being asked and who is still in.
import { ArrowDown, ArrowUp, Check, Hash, Heart, LayoutGrid, Snowflake, Type, Vibrate, X } from 'lucide-preact';
import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  Avatar,
  DoneWall,
  LookUp,
  RevealStage,
  RulesSheet,
  Timer,
  playerOf,
  sfx,
  u,
  useEphemeral,
  useServerClock,
  useServerNow,
  useSfxCue,
} from '../../client/kit';
import type { ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import { localNow } from '../../client/net/clock';
import type { Lobby } from '../../shared/types';
// Type-only import from logic.ts: a value import would pull zod and the game logic into this chunk.
import type { RDAction, RDView, Turn } from './logic';
import { ChainRunner } from './gestures';
import type { Puzzle, Tile } from './puzzles';
import { CURSE_COOLDOWN_MS, DUEL_HOLD_MS, DUEL_STEP_MS, LEAD_MS, MAX_CURSES, MOVE_LABEL, type Move, type Shape } from './rules';
import { armSensors, motionArmed, watchSensors } from './sensors';
import { play } from './sfx';
import './ui.css';

type Duel = NonNullable<RDView['duel']>;
type Progress = Record<string, number>;

const nameOf = (lobby: Lobby, id: string) => playerOf(lobby, id)?.name ?? 'Someone';
const colorOf = (lobby: Lobby, id: string) => playerOf(lobby, id)?.color ?? '#9aa5b1';
const hasTv = (lobby: Lobby) => lobby.mode === 'screen' && lobby.screenConnected;
const stepKey = (turnId: number, id: string) => `${turnId}:${id}`;
/** What a move says: a matching move says what to tap. */
const labelOf = (move: Move, puzzle?: Puzzle | null) => puzzle?.ask ?? MOVE_LABEL[move];
const tileName = (tile: Tile) => ('letter' in tile ? tile.letter : 'n' in tile ? String(tile.n) : `${tile.ink} ${tile.shape}`);

// ---------- pieces ----------

/** A shape: dashed, the line to trace; filled, a tile to tap. */
function Glyph({ shape, filled }: { shape: Shape; filled?: boolean }) {
  return (
    <svg
      viewBox="0 0 100 100"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      stroke-width="6"
      stroke-linejoin="round"
      stroke-dasharray={filled ? undefined : '11 10'}
      aria-hidden="true"
    >
      {shape === 'circle' ? (
        <circle cx="50" cy="50" r="43" />
      ) : shape === 'square' ? (
        <rect x="9" y="9" width="82" height="82" />
      ) : (
        <path d="M50 9L94 87H6Z" />
      )}
    </svg>
  );
}

function MoveSymbol({ move }: { move: Move }) {
  const taps = move === 'tap' ? 1 : move === 'double' ? 2 : move === 'triple' ? 3 : 0;
  const Icon = { up: ArrowUp, down: ArrowDown, pick: LayoutGrid, number: Hash, spell: Type, shake: Vibrate, freeze: Snowflake }[move as 'up'];
  return (
    <span class="rd-symbol" aria-hidden="true">
      {taps > 0 ? (
        <span class="rd-taps">
          {Array.from({ length: taps }, (_, i) => (
            <i key={i} />
          ))}
        </span>
      ) : move === 'hold' ? (
        <span class="rd-ring" />
      ) : move === 'circle' || move === 'triangle' || move === 'square' ? (
        <Glyph shape={move} />
      ) : (
        <Icon strokeWidth={2.5} />
      )}
    </span>
  );
}

/** The game's one motif: the royal sceptre. */
function Sceptre() {
  return (
    <svg class="rd-sceptre" viewBox="0 0 40 100" aria-hidden="true">
      <path d="M20 40v52" stroke="currentColor" stroke-width="6" stroke-linecap="round" fill="none" />
      <circle cx="20" cy="30" r="12" fill="currentColor" />
      <path d="M20 4v14M13 11h14" stroke="currentColor" stroke-width="5" stroke-linecap="round" fill="none" />
      <path d="M12 44h16" stroke="currentColor" stroke-width="6" stroke-linecap="round" fill="none" />
    </svg>
  );
}

function Lives({ lives, of, compact }: { lives: number; of: number; compact?: boolean }) {
  // Four or five hearts don't fit under a punch in a crowd: one heart and a number does.
  const counted = compact && of > 3;
  return (
    <span class="rd-lives" role="img" aria-label={`${lives} of ${of} lives`}>
      {Array.from({ length: counted ? 1 : of }, (_, i) => (
        <Heart key={i} class={i < lives ? 'is-full' : ''} aria-hidden="true" />
      ))}
      {counted && <span aria-hidden="true">{lives}</span>}
    </span>
  );
}

function Steps({ count, at }: { count: number; at: number }) {
  if (count < 2) return null;
  return (
    <span class="rd-steps" role="img" aria-label={`Move ${Math.min(at + 1, count)} of ${count}`}>
      {Array.from({ length: count }, (_, i) => (
        <i key={i} class={i < at ? 'is-done' : i === at ? 'is-now' : ''} />
      ))}
    </span>
  );
}

/** The whole gesture surface: shows each move in turn and judges it on this phone's clock. */
function Pad({
  moves,
  puzzles,
  windows,
  startAt,
  onStep,
  onDone,
  children,
}: {
  moves: readonly Move[];
  puzzles?: readonly (Puzzle | null)[];
  /** Null is practice: no clock, wrong touches ignored. */
  windows: readonly number[] | null;
  /** Local ms the first move starts. */
  startAt: number;
  onStep?(n: number): void;
  onDone(times: number[], failed: boolean): void;
  children?: ComponentChildren;
}) {
  const ref = useRef<ChainRunner | null>(null);
  const run = (ref.current ??= new ChainRunner(moves, windows, startAt, puzzles));
  const trail = useRef<SVGPolylineElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const seen = useRef('');
  const reported = useRef({ index: 0, done: false });
  const calls = useRef({ onStep, onDone });
  calls.current = { onStep, onDone };
  const [, redraw] = useState('');

  const sync = () => {
    const now = localNow();
    const last = reported.current;
    if (run.index !== last.index) calls.current.onStep?.(run.index);
    if (run.done && !last.done) calls.current.onDone(run.times, run.failed);
    reported.current = { index: run.index, done: run.done };
    trail.current?.setAttribute('points', run.stroke.map((p) => p.join(',')).join(' '));
    const window = run.windows?.[run.index];
    if (bar.current && window) bar.current.style.transform = `scaleX(${Math.max(0, Math.min(1, 1 - (now - run.moveAt) / window))})`;
    const state = `${run.index}:${run.picked.length}:${run.done}:${Math.max(0, Math.ceil((run.moveAt - now) / 1000))}:${now >= run.moveAt}`;
    if (state !== seen.current) redraw((seen.current = state));
  };

  useEffect(() => {
    // Clear any leftover text input focus (e.g. nickname input) so iOS Shake-to-Undo does not pop up.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.getSelection?.()?.removeAllRanges?.();
    let frame = 0;
    const loop = () => {
      run.tick(localNow());
      sync();
      frame = requestAnimationFrame(loop);
    };
    loop();
    const needs = (m: Move) => moves.includes(m);
    const stop = watchSensors(
      {
        shake: needs('shake') ? (t) => (run.shake(t), sync()) : undefined,
        jolt: needs('freeze') ? (t) => (run.jolt(t), sync()) : undefined,
      },
      windows === null,
    );
    return () => {
      cancelAnimationFrame(frame);
      stop();
    };
  }, []);

  const now = localNow();
  const live = !run.done && now >= run.moveAt;
  const waiting = !run.done && !live;

  const down = (x: number, y: number) => (run.down(x, y, localNow()), sync());
  const move = (x: number, y: number) => (run.pointerMove(x, y, localNow()), sync());
  const up = () => (run.up(localNow()), sync());
  const pick = (i: number) => (run.pick(i, localNow()), sync());
  const puzzle = live ? run.puzzle : null;
  /** Where a pointer is on the pad, so the trail is drawn under the finger. */
  const at = (e: JSX.TargetedPointerEvent<HTMLDivElement>): [number, number] => {
    const pad = e.currentTarget;
    const box = pad.getBoundingClientRect();
    return [Math.round(e.clientX - box.left - pad.clientLeft), Math.round(e.clientY - box.top - pad.clientTop)];
  };
  // Keyboard stand-ins: space or enter is a touch, arrows are swipes.
  const keyDown = (e: JSX.TargetedKeyboardEvent<HTMLDivElement>) => {
    if (e.repeat) return;
    if (e.key === ' ' || e.key === 'Enter') down(0, 0);
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      down(0, 0);
      move(0, e.key === 'ArrowUp' ? -100 : 100);
      up();
    } else return;
    e.preventDefault();
  };

  return (
    <div
      class={`rd-pad${live ? ' is-live' : ''}${live && run.move === 'freeze' ? ' is-freeze' : ''}${run.failed ? ' is-failed' : ''}`}
      role="application"
      aria-label={run.done ? 'Sceptre passed' : labelOf(run.move, run.puzzle)}
      tabIndex={0}
      onPointerDown={(e) => {
        e.preventDefault();
        if (!e.isPrimary) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        down(...at(e));
      }}
      onPointerMove={(e) => e.isPrimary && move(...at(e))}
      onPointerUp={(e) => e.isPrimary && up()}
      onPointerCancel={() => run.cancel()}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={keyDown}
      onKeyUp={(e) => (e.key === ' ' || e.key === 'Enter') && up()}
    >
      {children}
      <Steps count={moves.length} at={run.index} />
      <div class="rd-ask" aria-live="assertive">
        {run.done ? (
          <>
            <span class="rd-symbol">{run.failed ? <X strokeWidth={3} /> : <Check strokeWidth={3} />}</span>
            <p class="rd-word">{run.failed ? 'Missed!' : 'Obeyed!'}</p>
          </>
        ) : waiting && run.index === 0 ? (
          <p class="rd-word">{run.moveAt - now > LEAD_MS ? Math.ceil((run.moveAt - now) / 1000) : 'Get ready'}</p>
        ) : waiting ? (
          <span class="rd-symbol">
            <Check strokeWidth={3} />
          </span>
        ) : puzzle ? (
          <>
            <p class="rd-word">{puzzle.ask}</p>
            <div class={`rd-tiles rd-tiles-${puzzle.tiles.length}`}>
              {puzzle.tiles.map((tile, i) => (
                <button
                  key={`${run.index}:${i}`}
                  type="button"
                  class={`rd-tile${'ink' in tile ? ` rd-ink-${tile.ink}` : ''}${run.picked.includes(i) ? ' is-used' : ''}`}
                  aria-label={tileName(tile)}
                  aria-disabled={run.picked.includes(i)}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    pick(i);
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (!e.repeat) pick(i);
                  }}
                >
                  {'letter' in tile ? tile.letter : 'n' in tile ? tile.n : <Glyph shape={tile.shape} filled />}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <MoveSymbol move={run.move} />
            <p class="rd-word">{MOVE_LABEL[run.move]}</p>
          </>
        )}
      </div>
      <svg class="rd-trail" aria-hidden="true">
        <polyline ref={trail} />
      </svg>
      {windows && <span class="rd-drain" ref={bar} hidden={!live} />}
    </div>
  );
}

// ---------- phone pages ----------

/** Shake first: it needs the permission, so it is never lost to the deadline. */
const PRACTICE: readonly Move[] = ['shake', 'tap', 'double', 'triple', 'up', 'down', 'hold', 'circle', 'triangle', 'square', 'pick', 'spell'];
const PRACTICE_PUZZLE: Puzzle = {
  ask: 'Tap the blue square',
  tiles: [
    { shape: 'circle', ink: 'blue' },
    { shape: 'square', ink: 'red' },
    { shape: 'square', ink: 'blue' },
    { shape: 'triangle', ink: 'yellow' },
  ],
  right: [2],
};
const PRACTICE_SPELLING: Puzzle = {
  ask: 'Spell SON',
  tiles: [{ letter: 'O' }, { letter: 'N' }, { letter: 'S' }],
  right: [2, 0, 1],
  spell: 'word',
};

function Rehearsal({ view, send, lobby, me }: Pick<PlayerProps<RDView, RDAction>, 'view' | 'send' | 'lobby' | 'me'>) {
  const clock = useServerClock();
  const [steps, setSteps] = useState<Move[] | null>(null);
  const [step, setStep] = useState(0);
  const managed = useRef({ shake: false });
  const ready = view.ready.includes(me);
  const finish = () =>
    send({ type: 'ready', ...managed.current, rtt: Number.isFinite(clock.rtt) ? Math.min(10_000, Math.round(clock.rtt)) : 300 });

  // Time running out keeps whatever this phone managed so far.
  useEffect(() => {
    if (ready || !view.deadline) return;
    const t = setTimeout(finish, Math.max(0, clock.toLocal(view.deadline) - localNow() - 1500));
    return () => clearTimeout(t);
  }, [ready, view.deadline]);

  if (ready)
    return (
      <section class="g-stack g-center rd-center">
        <p class="g-title">Ready!</p>
        <DoneWall lobby={lobby} ids={view.players.filter((id) => view.lives[id] > 0)} done={view.ready} />
      </section>
    );

  if (!steps)
    return (
      <section class="g-fill rd-arm">
        <div class="g-spread">
          <span class="eyebrow">Rehearsal</span>
          <Timer deadline={view.deadline} quiet />
        </div>
        <div class="rd-ask">
          <Sceptre />
          <p class="g-muted">Say yes to motion.</p>
        </div>
        <button
          type="button"
          class="btn btn-primary btn-block"
          onClick={() => {
            sfx.armLocal();
            void armSensors().then(() => setSteps(PRACTICE.filter((m) => m !== 'shake' || motionArmed())));
          }}
        >
          Arm your sceptre
        </button>
      </section>
    );

  const move = steps[step];
  const next = () => {
    if (step + 1 < steps.length) setStep(step + 1);
    else finish();
  };
  return (
    <section class="g-fill rd-turn">
      <div class="g-spread">
        <span class="eyebrow">Try each move</span>
        <Steps count={steps.length} at={step} />
      </div>
      <Pad
        key={move}
        moves={[move]}
        puzzles={move === 'pick' ? [PRACTICE_PUZZLE] : move === 'spell' ? [PRACTICE_SPELLING] : []}
        windows={null}
        startAt={localNow()}
        onDone={() => {
          if (move === 'shake') managed.current.shake = true;
          next();
        }}
      />
      {move === 'shake' && (
        <button type="button" class="btn btn-block rd-skip-btn" onClick={next}>
          My phone can’t do this (skip shake)
        </button>
      )}
    </section>
  );
}

function Holding({ turn, view, send, me }: { turn: Turn; view: RDView; send(a: RDAction): void; me: string }) {
  const [startAt] = useState(() => localNow() + LEAD_MS);
  useEffect(() => {
    play('land', { local: true });
    navigator.vibrate?.([80, 60, 80]);
  }, []);
  return (
    <section class="g-fill rd-turn rd-flash">
      <Pad
        moves={turn.moves}
        puzzles={turn.puzzles}
        windows={turn.windows}
        startAt={startAt}
        onStep={(n) => n < turn.moves.length && send({ type: 'live', turnId: turn.id, n })}
        onDone={(times, failed) => send({ type: 'turn', turnId: turn.id, times, failed })}
      >
        <Lives lives={view.lives[me]} of={view.startLives} />
      </Pad>
    </section>
  );
}

function Waiting({ view, lobby, me }: { view: RDView; lobby: Lobby; me: string }) {
  const [, setArmed] = useState(0);
  // A reloaded page has lost its permission: ask again before the sceptre comes round.
  const asleep = !!view.you?.caps?.shake && !motionArmed();
  return (
    <section class="g-stack g-center rd-center rd-wait">
      <Lives lives={view.lives[me]} of={view.startLives} />
      {hasTv(lobby) ? (
        <LookUp lobby={lobby} words="Watch the sceptre" />
      ) : (
        <ul class="g-list rd-holders">
          {view.turns.map((t) => (
            <li key={t.id}>
              <Avatar name={nameOf(lobby, t.holder)} color={colorOf(lobby, t.holder)} size="56px" label />
              <Sceptre />
            </li>
          ))}
        </ul>
      )}
      {asleep && (
        <button type="button" class="btn btn-block" onClick={() => (sfx.armLocal(), void armSensors().then(() => setArmed((n) => n + 1)))}>
          Wake your sceptre
        </button>
      )}
    </section>
  );
}

function Jester({ view, send, lobby }: { view: RDView; send(a: RDAction): void; lobby: Lobby }) {
  const now = useServerNow(500);
  const readyAt = view.you?.curseReadyAt ?? 0;
  const cooling = now < readyAt;
  return (
    <section class="g-stack">
      <div class="g-spread">
        <p class="g-title">Court jester</p>
        <Timer deadline={cooling ? readyAt : null} total={CURSE_COOLDOWN_MS} quiet />
      </div>
      <p class="g-muted">Tap a guest to add a move.</p>
      <div class="rd-targets">
        {view.players
          .filter((id) => view.lives[id] > 0)
          .map((id) => {
            const curses = view.curses[id] ?? 0;
            return (
              <button key={id} type="button" class="rd-target" disabled={cooling || curses >= MAX_CURSES} onClick={() => send({ type: 'curse', target: id })}>
                <Avatar name={nameOf(lobby, id)} color={colorOf(lobby, id)} label />
                {curses > 0 && <span class="rd-curse">+{curses}</span>}
              </button>
            );
          })}
      </div>
    </section>
  );
}

// ---------- duel, outcome and crown (shared by phone and TV) ----------

function Fighter({ id, lobby, view, size }: { id: string; lobby: Lobby; view: RDView; size: string }) {
  return (
    <div class="rd-fighter">
      <Avatar name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={size} label />
      <Lives lives={view.lives[id]} of={view.startLives} />
    </div>
  );
}

function DuelReveal({ duel, view, lobby, size }: { duel: Duel; view: RDView; lobby: Lobby; size: string }) {
  return (
    <RevealStage
      key={duel.id}
      class="rd-reveal"
      startAt={duel.introAt}
      interval={DUEL_STEP_MS}
      sound={() => play('boom')}
      items={[
        <p class="rd-royal">Royal</p>,
        <p class="rd-royal">Duel</p>,
        <Fighter id={duel.a} lobby={lobby} view={view} size={size} />,
        <Fighter id={duel.b} lobby={lobby} view={view} size={size} />,
      ]}
    />
  );
}

function Duellist({ duel, view, send, lobby, me }: { duel: Duel; view: RDView; send(a: RDAction): void; lobby: Lobby; me: string }) {
  const clock = useServerClock();
  const now = useServerNow(200);
  if (duel.reported.includes(me)) return <LookUp lobby={lobby} words="Wait your rival" />;
  if (now < duel.goAt - DUEL_HOLD_MS)
    return hasTv(lobby) ? <LookUp lobby={lobby} words="Royal duel" /> : <DuelReveal duel={duel} view={view} lobby={lobby} size="64px" />;
  return (
    <section class="g-fill rd-turn">
      <Pad
        key={duel.id}
        moves={duel.moves}
        puzzles={duel.puzzles}
        windows={duel.windows}
        startAt={clock.toLocal(duel.goAt)}
        onStep={(n) => n < duel.moves.length && send({ type: 'live', turnId: duel.id, n })}
        onDone={(times, failed) => send({ type: 'turn', turnId: duel.id, times, failed })}
      />
    </section>
  );
}

function Outcome({ duel, lobby, view, size }: { duel: Duel; lobby: Lobby; view: RDView; size: string }) {
  return (
    <section class="g-stack g-center rd-center">
      {duel.loser ? (
        <>
          <Fighter id={duel.loser} lobby={lobby} view={view} size={size} />
          <p class="g-title">loses a life!</p>
        </>
      ) : (
        <p class="g-title">A dead heat!</p>
      )}
    </section>
  );
}

function Crown({ view, lobby, size }: { view: RDView; lobby: Lobby; size: string }) {
  return (
    <section class="g-stack g-center rd-center">
      <div class="g-row rd-winners">
        {view.winners.map((id) => (
          <Avatar key={id} name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={size} label pop />
        ))}
      </div>
      <p class="g-title">{view.winners.length > 1 ? 'share the crown!' : view.winners.length ? 'wears the crown!' : 'The sceptre lies unclaimed.'}</p>
    </section>
  );
}

// ---------- sound ----------

/** Moves completed per chain, from the holders' progress messages (TV and spectators). */
function useProgress(): Progress {
  const [steps, setSteps] = useState<Progress>({});
  useEphemeral((p) => {
    const m = p as { kind?: string; turnId?: number; id?: string; n?: number };
    if (m?.kind === 'rd-step') setSteps((s) => ({ ...s, [stepKey(m.turnId!, m.id!)]: m.n! }));
  });
  return steps;
}

/** Cues for the room's audio device. */
function useCues(view: RDView): void {
  useSfxCue(view.hit?.n, () => play('hit'));
  const newest = view.turns.reduce((max, t) => Math.max(max, t.id), 0);
  useSfxCue(newest || null, () => play('land'));
}

// ---------- views ----------

function Player({ view, send, lobby, me }: PlayerProps<RDView, RDAction>) {
  useCues(view);
  const alive = view.lives[me] > 0;
  const duel = view.duel;
  switch (view.phase) {
    case 'rehearsal':
      return <Rehearsal view={view} send={send} lobby={lobby} me={me} />;
    case 'countdown':
      return (
        <section class="g-stack g-center rd-center">
          <p class="g-call">Get ready</p>
          <Timer deadline={view.deadline} />
        </section>
      );
    case 'play': {
      const turn = view.turns.find((t) => t.holder === me);
      if (turn) return <Holding key={turn.id} turn={turn} view={view} send={send} me={me} />;
      return alive ? <Waiting view={view} lobby={lobby} me={me} /> : <Jester view={view} send={send} lobby={lobby} />;
    }
    case 'duelIntro':
    case 'duel':
      if (!duel) return null;
      if (me === duel.a || me === duel.b) return <Duellist key={duel.id} duel={duel} view={view} send={send} lobby={lobby} me={me} />;
      if (hasTv(lobby)) return <LookUp lobby={lobby} words="Watch the duel" />;
      return <DuelReveal duel={duel} view={view} lobby={lobby} size="64px" />;
    case 'duelResult':
      return duel && <Outcome duel={duel} lobby={lobby} view={view} size="96px" />;
    default:
      return <Crown view={view} lobby={lobby} size="96px" />;
  }
}

function Spotlight({
  id,
  moves,
  puzzles,
  at,
  view,
  lobby,
  big,
}: {
  id: string;
  moves: readonly Move[];
  puzzles: readonly (Puzzle | null)[];
  at: number;
  view: RDView;
  lobby: Lobby;
  big: boolean;
}) {
  const crowded = view.turns.length > 3;
  const now = Math.min(at, moves.length - 1);
  const move = moves[now];
  const cursed = view.turns.find((t) => t.holder === id)?.cursed ?? 0;
  return (
    <div class={`rd-spot${puzzles[now] ? ' rd-spot-ask' : ''}`}>
      <div class="rd-who">
        <Avatar name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={u(big ? 9 : crowded ? 5.5 : 7)} label />
        <Sceptre />
      </div>
      <Lives lives={view.lives[id]} of={view.startLives} />
      <MoveSymbol move={move} />
      <p class="rd-word">{labelOf(move, puzzles[now])}</p>
      <Steps count={moves.length} at={at} />
      {cursed > 0 && <span class="rd-curse">+{cursed}</span>}
    </div>
  );
}

function Screen({ view, lobby }: ScreenProps<RDView>) {
  const steps = useProgress();
  useCues(view);
  const duel = view.duel;
  // One or two sceptres in a small room get the whole screen; a crowd needs the space for its wall.
  const big = view.turns.length <= 2 && view.players.length <= 12;
  const many = view.turns.length > 3;
  const lots = view.turns.length > 6;

  let body: ComponentChildren;
  if (view.phase === 'rehearsal')
    body = (
      <section class="g-center">
        <p class="g-title">Arm your sceptres</p>
        <DoneWall lobby={lobby} ids={view.players.filter((id) => view.lives[id] > 0)} done={view.ready} size={u(8)} named />
        <Timer deadline={view.deadline} quiet />
      </section>
    );
  else if (view.phase === 'countdown')
    body = (
      <section class="g-center">
        <p class="g-call">Get ready</p>
        <Timer deadline={view.deadline} />
      </section>
    );
  else if (view.phase === 'play')
    body = (
      <>
        <div class={`rd-spots${big ? ' rd-big' : lots ? ' rd-many rd-lots' : many ? ' rd-many' : ''}`}>
          {view.turns.map((t) => (
            <Spotlight key={t.id} id={t.holder} moves={t.moves} puzzles={t.puzzles} at={steps[stepKey(t.id, t.holder)] ?? 0} view={view} lobby={lobby} big={big} />
          ))}
        </div>
        {view.hit?.out && (
          <p key={view.hit.n} class="rd-banner">
            {nameOf(lobby, view.hit.id)} is out!
          </p>
        )}
        <ul class="rd-wall">
          {view.players.map((id) => (
            <li key={id} class={view.lives[id] > 0 ? (view.turns.some((t) => t.holder === id) ? 'is-holding' : '') : 'is-out'}>
              <Avatar name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={u(5)} label />
              <Lives lives={view.lives[id]} of={view.startLives} compact />
              {(view.curses[id] ?? 0) > 0 && <span class="rd-curse">+{view.curses[id]}</span>}
            </li>
          ))}
        </ul>
      </>
    );
  else if (view.phase === 'duelIntro' && duel) body = <DuelReveal duel={duel} view={view} lobby={lobby} size={u(10)} />;
  else if (view.phase === 'duel' && duel)
    body = (
      <div class="rd-spots rd-big">
        {[duel.a, duel.b].map((id) => (
          <Spotlight key={id} id={id} moves={duel.moves} puzzles={duel.puzzles} at={steps[stepKey(duel.id, id)] ?? 0} view={view} lobby={lobby} big />
        ))}
      </div>
    );
  else if (view.phase === 'duelResult' && duel) body = <Outcome duel={duel} lobby={lobby} view={view} size={u(16)} />;
  else body = <Crown view={view} lobby={lobby} size={u(18)} />;

  return <section class="rd-screen">{body}</section>;
}

function Rules() {
  return (
    <RulesSheet
      story="King Mustard dropped the royal sceptre in the soup, and now it is far too hot to keep. Whoever holds it must obey my decrees, quickly, or give up a life!"
      how={[
        'Try each move once. Say yes to motion.',
        'When the sceptre lands on you, do each move as it appears.',
        'Trace shapes in one line, and read every “tap” and “spell” decree closely.',
        'Out of lives? Become a court jester and add moves to others.',
        'The last two meet in the Royal Duel: ten moves each, at once.',
      ]}
      scoring={['One point, plus one for every guest you outlast.']}
      note="A wrong move or a slow one costs a life, but a poor shape can be drawn again while there’s time. Freeze means touch nothing and hold still."
    />
  );
}

export default { Player, Screen, Rules } satisfies ClientGameModule;
