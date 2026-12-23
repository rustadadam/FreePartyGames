// Royal Decree UI. On the holder's phone the whole page is the gesture pad; the TV shows who
// holds a sceptre, what they are being asked and who is still in.
import { ArrowDown, ArrowUp, Check, Hash, Heart, LayoutGrid, Pointer, Snowflake, Type, Vibrate, Wand, X } from 'lucide-preact';
import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  Avatar,
  Cameo,
  DoneWall,
  LookUp,
  RevealStage,
  RulesSheet,
  Timer,
  playerOf,
  sfx,
  u,
  useEphemeral,
  usePaused,
  useServerClock,
  useServerNow,
  useSfxCue,
  type CameoCue,
} from '../../client/kit';
import { PRINCE_ART } from '../../client/cast/prince';
import type { ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import type { HowSteps } from '../../client/kit';
import type { Lobby } from '../../shared/types';
// Type-only import from logic.ts: a value import would pull zod and the game logic into this chunk.
import type { RDAction, RDView, Turn } from './logic';
import { ChainRunner, moveTime } from './gestures';
import type { Puzzle, Tile } from './puzzles';
import {
  DUEL_HOLD_MS,
  DUEL_RESULT_MS,
  DUEL_STEP_MS,
  GAP_MS,
  GOLDEN_LEAD_MS,
  LEAD_MS,
  MAX_TOUCH_POINTS,
  MOVE_LABEL,
  SUSPENSE_MS,
  TOUCH_SEND_MS,
  type Move,
  type Shape,
} from './rules';
import { armSensors, motionArmed, watchSensors } from './sensors';
import { moment, type MomentName } from './cast';
import { play } from './sfx';
import './ui.css';

type Duel = NonNullable<RDView['duel']>;
/** A touch on the holder's pad, sent for the TV's echo (the `live` action without its ids). */
type Touch = { n: number; start?: boolean; pts?: number[]; aspect?: number; tile?: number };
/** What the TV knows of one chain in progress, from the holder's `live` messages. */
interface Live {
  /** The move being worked on. */
  n: number;
  /** When that move began (moveTime), for its time bar (move 0 starts from when the turn appeared). */
  since: number | null;
  /** The latest touch: its points so far (0..1000 on the pad), and a count that ticks per touch. */
  touch: { seq: number; n: number; pts: number[]; aspect: number } | null;
  /** Tiles tapped during move `n`. */
  tiles: { n: number; hits: number[] } | null;
}

const nameOf = (lobby: Lobby, id: string) => playerOf(lobby, id)?.name ?? 'Someone';
const colorOf = (lobby: Lobby, id: string) => playerOf(lobby, id)?.color ?? '#9aa5b1';
const hasTv = (lobby: Lobby) => lobby.mode === 'screen' && lobby.screenConnected;
const stepKey = (turnId: number, id: string) => `${turnId}:${id}`;
/** What a move says: a matching move says what to tap. */
const labelOf = (move: Move, puzzle?: Puzzle | null) => puzzle?.ask ?? MOVE_LABEL[move];
const tileName = (tile: Tile) => ('letter' in tile ? tile.letter : 'n' in tile ? String(tile.n) : `${tile.ink} ${tile.shape}`);
const tileClass = (tile: Tile) => `rd-tile${'ink' in tile ? ` rd-ink-${tile.ink}` : ''}`;
const isTrace = (m: Move): m is Shape => m === 'circle' || m === 'triangle' || m === 'square';
/** Flat x,y pairs as SVG points. */
const pairs = (pts: readonly number[]) => pts.reduce((out, v, i) => (i % 2 ? `${out},${v}` : `${out} ${v}`), '').trim();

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

function TileFace({ tile }: { tile: Tile }) {
  return <>{'letter' in tile ? tile.letter : 'n' in tile ? tile.n : <Glyph shape={tile.shape} filled />}</>;
}

/** The TV's copy of a matching move's tiles, with the holder's taps lit. */
function TileBoard({ puzzle, hits }: { puzzle: Puzzle; hits: readonly number[] }) {
  return (
    <span class="rd-symbol" aria-hidden="true">
      <span class={`rd-tiles rd-tiles-${puzzle.tiles.length}`}>
        {puzzle.tiles.map((tile, i) => (
          <span key={i} class={`${tileClass(tile)}${hits.includes(i) ? ' is-hit' : ''}`}>
            <TileFace tile={tile} />
          </span>
        ))}
      </span>
    </span>
  );
}

function MoveSymbol({ move, children }: { move: Move; children?: ComponentChildren }) {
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
      {children}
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
  // The heart that just broke (or came back) plays its moment.
  const prev = useRef(lives);
  const [change, setChange] = useState<{ i: number; lost: boolean; n: number } | null>(null);
  useEffect(() => {
    const was = prev.current;
    prev.current = lives;
    if (lives === was) return;
    const lost = lives < was;
    setChange((c) => ({ i: counted ? 0 : lost ? lives : lives - 1, lost, n: (c?.n ?? 0) + 1 }));
  }, [lives]);
  return (
    <span class="rd-lives" role="img" aria-label={`${lives} of ${of} lives`}>
      {Array.from({ length: counted ? 1 : of }, (_, i) => {
        const moment = change?.i === i ? (change.lost ? ' is-breaking' : ' is-gaining') : '';
        return <Heart key={moment ? `${i}:${change!.n}` : i} class={`${i < lives ? 'is-full' : ''}${moment}`} aria-hidden="true" />;
      })}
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

/** The whole gesture surface: shows each move in turn and judges it on this phone's clock (moveTime). */
function Pad({
  moves,
  puzzles,
  windows,
  startAt,
  onStep,
  onDone,
  onTouch,
  ready,
  obeyed,
  children,
}: {
  moves: readonly Move[];
  puzzles?: readonly (Puzzle | null)[];
  /** Null is practice: no clock, wrong touches ignored. */
  windows: readonly number[] | null;
  /** When the first move starts, on moveTime. */
  startAt: number;
  onStep?(n: number): void;
  onDone(times: number[], failed: boolean): void;
  /** Where the finger is, for the TV's echo (played turns only). */
  onTouch?(touch: Touch): void;
  /** Shown before the first move instead of the countdown. */
  ready?: string;
  /** Shown when the chain is obeyed. */
  obeyed?: string;
  children?: ComponentChildren;
}) {
  const clock = useServerClock();
  const ref = useRef<ChainRunner | null>(null);
  const run = (ref.current ??= new ChainRunner(moves, windows, startAt, puzzles));
  const trail = useRef<SVGPolylineElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const seen = useRef('');
  const reported = useRef({ index: 0, done: false });
  const calls = useRef({ onStep, onDone, onTouch });
  calls.current = { onStep, onDone, onTouch };
  /** The finger on the pad: points not yet sent, and when the last burst went. */
  const finger = useRef<{ pts: number[]; sentAt: number } | null>(null);
  const [, redraw] = useState('');

  const sync = () => {
    const now = moveTime(clock);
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

  /** Gives the runner a touch, a motion or a tick. While the host has paused, nothing counts. */
  const feed = (event: (t: number) => void) => {
    if (clock.paused) return;
    event(moveTime(clock));
    sync();
  };

  useEffect(() => {
    // Clear any leftover text input focus (e.g. nickname input) so iOS Shake-to-Undo does not pop up.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    window.getSelection?.()?.removeAllRanges?.();
    let frame = 0;
    const loop = () => {
      feed((t) => run.tick(t));
      frame = requestAnimationFrame(loop);
    };
    loop();
    const needs = (m: Move) => moves.includes(m);
    const stop = watchSensors(
      {
        shake: needs('shake') ? () => feed((t) => run.shake(t)) : undefined,
        jolt: needs('freeze') ? () => feed((t) => run.jolt(t)) : undefined,
        idle: () => clock.paused,
      },
      windows === null,
    );
    const unsubscribe = clock.subscribe(() => {
      if (!clock.paused) return;
      run.interrupt(moveTime(clock));
      finger.current = null;
    });
    return () => {
      cancelAnimationFrame(frame);
      stop();
      unsubscribe();
    };
  }, []);

  const now = moveTime(clock);
  const live = !run.done && now >= run.moveAt;
  const waiting = !run.done && !live;

  const down = (x: number, y: number) => feed((t) => run.down(x, y, t));
  const move = (x: number, y: number) => feed((t) => run.pointerMove(x, y, t));
  const up = () => feed((t) => run.up(t));
  const pick = (i: number) => feed((t) => run.pick(i, t));
  const puzzle = live ? run.puzzle : null;
  /** Where a pointer is on the pad, so the trail is drawn under the finger. */
  const at = (e: JSX.TargetedPointerEvent<HTMLDivElement>): [number, number] => {
    const pad = e.currentTarget;
    const box = pad.getBoundingClientRect();
    return [Math.round(e.clientX - box.left - pad.clientLeft), Math.round(e.clientY - box.top - pad.clientTop)];
  };
  // The TV's echo. Sent before the move is judged, so `n` is the move the touch was for.
  const touch = (t: Touch) => {
    if (!clock.paused && !run.done && run.windows) calls.current.onTouch?.(t);
  };
  const onGrid = (v: number, size: number) => Math.max(0, Math.min(1000, Math.round((v / (size || 1)) * 1000)));
  const fingerDown = (pad: HTMLElement, x: number, y: number) => {
    finger.current = { pts: [], sentAt: performance.now() };
    const aspect = Math.max(100, Math.min(10_000, Math.round((pad.clientWidth / (pad.clientHeight || 1)) * 1000)));
    touch({ n: run.index, start: true, pts: [onGrid(x, pad.clientWidth), onGrid(y, pad.clientHeight)], aspect });
  };
  const fingerMove = (pad: HTMLElement, x: number, y: number) => {
    const f = finger.current;
    if (!f) return;
    f.pts.push(onGrid(x, pad.clientWidth), onGrid(y, pad.clientHeight));
    if (performance.now() - f.sentAt >= TOUCH_SEND_MS || f.pts.length >= 2 * MAX_TOUCH_POINTS) fingerSend();
  };
  const fingerSend = () => {
    const f = finger.current;
    if (!f?.pts.length) return;
    touch({ n: run.index, pts: f.pts });
    f.pts = [];
    f.sentAt = performance.now();
  };
  const fingerUp = () => {
    fingerSend();
    finger.current = null;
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
      class={`rd-pad${live ? ' is-live' : ''}${live && run.move === 'freeze' ? ' is-freeze' : ''}${run.done ? (run.failed ? ' is-failed' : ' is-obeyed') : ''}`}
      role="application"
      aria-label={run.done ? 'Sceptre passed' : labelOf(run.move, run.puzzle)}
      tabIndex={0}
      onPointerDown={(e) => {
        e.preventDefault();
        if (!e.isPrimary) return;
        e.currentTarget.setPointerCapture?.(e.pointerId);
        const [x, y] = at(e);
        fingerDown(e.currentTarget, x, y);
        down(x, y);
      }}
      onPointerMove={(e) => {
        if (!e.isPrimary) return;
        const [x, y] = at(e);
        fingerMove(e.currentTarget, x, y);
        move(x, y);
      }}
      onPointerUp={(e) => {
        if (!e.isPrimary) return;
        fingerUp();
        up();
      }}
      onPointerCancel={() => {
        fingerUp();
        run.cancel();
      }}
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
            <p class="rd-word">{run.failed ? 'Missed!' : (obeyed ?? 'Obeyed!')}</p>
          </>
        ) : waiting && run.index === 0 ? (
          <p class="rd-word">{ready ?? (run.moveAt - now > LEAD_MS ? Math.ceil((run.moveAt - now) / 1000) : 'Get ready')}</p>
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
                  class={`${tileClass(tile)}${run.picked.includes(i) ? ' is-used' : ''}`}
                  aria-label={tileName(tile)}
                  aria-disabled={run.picked.includes(i)}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    touch({ n: run.index, tile: i });
                    pick(i);
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' && e.key !== ' ') return;
                    e.preventDefault();
                    e.stopPropagation();
                    if (!e.repeat) pick(i);
                  }}
                >
                  <TileFace tile={tile} />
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

/** Whether this player shook when they last got through the rehearsal (sessionStorage), or null if never. */
function rehearsedShake(key: string): boolean | null {
  try {
    const kept = sessionStorage.getItem(key);
    return kept === null ? null : kept === '1';
  } catch {
    return null; // Storage blocked: practise every time.
  }
}

function keepRehearsal(key: string, shake: boolean): void {
  try {
    sessionStorage.setItem(key, shake ? '1' : '0');
  } catch {
    // Storage blocked: nothing to keep.
  }
}

function Rehearsal({ view, send, lobby, me }: Pick<PlayerProps<RDView, RDAction>, 'view' | 'send' | 'lobby' | 'me'>) {
  const clock = useServerClock();
  const [steps, setSteps] = useState<Move[] | null>(null);
  const [step, setStep] = useState(0);
  const managed = useRef({ shake: false });
  const ready = view.ready.includes(me);
  // Once per room for each player, so only a newcomer practises.
  const key = `fpg:rehearsed:royal-decree:${lobby.code}:${me}`;
  const [past] = useState(() => rehearsedShake(key));
  // No taps at all, unless a reload lost the motion permission a shaker needs.
  const [skip] = useState(() => past === false || (past === true && motionArmed()));
  const finish = () =>
    send({ type: 'ready', ...managed.current, rtt: Number.isFinite(clock.rtt) ? Math.min(10_000, Math.round(clock.rtt)) : 300 });

  const finishAsBefore = () => {
    managed.current.shake = !!past && motionArmed();
    finish();
  };

  // Keyed to `ready`: a phone that slept through a restart still shows the last game's rehearsal,
  // marked ready, and has to send once the new view says it isn't.
  useEffect(() => {
    if (!skip || ready) return;
    sfx.armLocal();
    finishAsBefore();
  }, [ready]);

  // Time running out keeps whatever this phone managed so far.
  useEffect(() => {
    if (ready || !view.deadline) return;
    return clock.at(view.deadline - 1500, finish);
  }, [ready, view.deadline]);

  if (ready || skip)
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
            void armSensors().then(() => {
              if (past !== null) finishAsBefore();
              else setSteps(PRACTICE.filter((m) => m !== 'shake' || motionArmed()));
            });
          }}
        >
          Arm your sceptre
        </button>
      </section>
    );

  const move = steps[step];
  const next = () => {
    if (step + 1 < steps.length) return setStep(step + 1);
    keepRehearsal(key, managed.current.shake);
    finish();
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
        startAt={moveTime(clock)}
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
  const clock = useServerClock();
  const [startAt] = useState(() => moveTime(clock) + (turn.golden ? GOLDEN_LEAD_MS : LEAD_MS));
  useEffect(() => {
    play('land', { local: true });
    navigator.vibrate?.(turn.golden ? [80, 60, 80, 60, 240] : [80, 60, 80]);
  }, []);
  return (
    <section class={`g-fill rd-turn rd-flash${turn.golden ? ' rd-golden' : ''}`}>
      <Pad
        moves={turn.moves}
        puzzles={turn.puzzles}
        windows={turn.windows}
        startAt={startAt}
        ready={turn.golden ? 'Golden sceptre!' : undefined}
        obeyed={turn.golden ? 'Back in!' : undefined}
        onStep={(n) => n < turn.moves.length && send({ type: 'live', turnId: turn.id, n })}
        onTouch={(t) => send({ type: 'live', turnId: turn.id, ...t })}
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
  // Knocked out, with a golden sceptre still to come.
  const owed = !(view.lives[me] > 0) && !!view.you?.golden;
  return (
    <section class="g-stack g-center rd-center rd-wait">
      <Lives lives={view.lives[me]} of={view.startLives} />
      {owed ? (
        <div class="g-stack g-center rd-owed">
          <Sceptre />
          <p class="g-muted">A golden sceptre may bring you back.</p>
        </div>
      ) : hasTv(lobby) ? (
        <LookUp lobby={lobby} words="Watch the sceptre" />
      ) : (
        <ul class="g-list rd-holders">
          {view.turns.map((t) => (
            <li key={t.id} class={t.golden ? 'rd-golden' : ''}>
              <Avatar name={nameOf(lobby, t.holder)} color={colorOf(lobby, t.holder)} size="56px" label />
              {t.result ? (
                <span class={`rd-mark ${t.result.ok ? 'is-ok' : 'is-miss'}`}>{t.result.ok ? <Check strokeWidth={3} /> : <X strokeWidth={3} />}</span>
              ) : (
                <Sceptre />
              )}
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
      class="rd-reveal rd-center"
      startAt={duel.introAt}
      interval={DUEL_STEP_MS}
      sound={() => play('boom')}
      items={[
        <Fighter id={duel.a} lobby={lobby} view={view} size={size} />,
        <Fighter id={duel.b} lobby={lobby} view={view} size={size} />,
      ]}
    />
  );
}

function Duellist({ duel, view, send, lobby, me }: { duel: Duel; view: RDView; send(a: RDAction): void; lobby: Lobby; me: string }) {
  const clock = useServerClock();
  const now = useServerNow(200);
  // This phone's own Obeyed / Missed stays up until the verdict; a reloaded phone just waits.
  const [played, setPlayed] = useState(false);
  if (duel.finished[me] && !played) return <LookUp lobby={lobby} words="Wait for rival" />;
  if (now < duel.goAt - DUEL_HOLD_MS)
    return hasTv(lobby) ? <LookUp lobby={lobby} words="Get ready" /> : <DuelReveal duel={duel} view={view} lobby={lobby} size="96px" />;
  return (
    <section class="g-fill rd-turn">
      <Pad
        key={duel.id}
        moves={duel.moves}
        puzzles={duel.puzzles}
        windows={duel.windows}
        startAt={moveTime(clock, duel.goAt)}
        onStep={(n) => n < duel.moves.length && send({ type: 'live', turnId: duel.id, n })}
        onTouch={(t) => send({ type: 'live', turnId: duel.id, ...t })}
        onDone={(times, failed) => {
          setPlayed(true);
          send({ type: 'turn', turnId: duel.id, times, failed });
        }}
      />
    </section>
  );
}

function Outcome({ duel, lobby, view, size }: { duel: Duel; lobby: Lobby; view: RDView; size: string }) {
  // The verdict waits a breath while the Prince builds the suspense, on every device at once.
  const now = useServerNow(100);
  const waiting = view.deadline !== null && now < view.deadline - DUEL_RESULT_MS + SUSPENSE_MS;
  return (
    <section class="g-stack g-center rd-center">
      {waiting ? (
        <p class="g-title">The court holds its breath...</p>
      ) : duel.loser ? (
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

// ---------- live progress and sound ----------

const NO_LIVE: Live = { n: 0, since: null, touch: null, tiles: null };
/** Points kept per touch for the TV's line (a long trace keeps its newest). */
const MAX_TRAIL = 600;

/** Each chain's progress and touches, from the holders' `live` messages (TV and other phones). */
function useLive(): Record<string, Live> {
  const clock = useServerClock();
  const [live, setLive] = useState<Record<string, Live>>({});
  useEphemeral((p) => {
    const m = p as Partial<Touch> & { kind?: string; turnId?: number; id?: string };
    if (m?.kind !== 'rd-step' || typeof m.turnId !== 'number' || typeof m.id !== 'string' || typeof m.n !== 'number') return;
    const key = stepKey(m.turnId, m.id);
    const n = m.n;
    const at = moveTime(clock);
    setLive((all) => {
      const was = all[key] ?? NO_LIVE;
      const next: Live = { ...was };
      // The next move shows GAP_MS after the last one was obeyed.
      if (n > was.n) Object.assign(next, { n, since: at + GAP_MS });
      if (Array.isArray(m.pts)) {
        const t = was.touch;
        next.touch =
          m.start || !t
            ? { seq: (t?.seq ?? 0) + 1, n, pts: m.pts, aspect: m.aspect ?? t?.aspect ?? 1000 }
            : { ...t, pts: [...t.pts, ...m.pts].slice(-MAX_TRAIL) };
      }
      if (typeof m.tile === 'number') next.tiles = { n, hits: was.tiles?.n === n ? [...was.tiles.hits, m.tile] : [m.tile] };
      return { ...all, [key]: next };
    });
  });
  return live;
}

/** When each turn was first seen here (moveTime): its first move starts one catch beat later. */
function useFirstSeen(ids: readonly number[]): ReadonlyMap<number, number> {
  const clock = useServerClock();
  const seen = useRef(new Map<number, number>());
  const now = moveTime(clock);
  for (const id of ids) if (!seen.current.has(id)) seen.current.set(id, now);
  return seen.current;
}

/** Plays `cue` each time `n` climbs past the highest it has been (never on mount). */
function useRise(n: number, cue: () => void): void {
  const top = useRef(n);
  useEffect(() => {
    if (n <= top.current) return;
    top.current = n;
    cue();
  }, [n]);
}

/** The newest turn id that passes `test`, or 0. */
const newest = (turns: readonly Turn[], test: (t: Turn) => boolean) => turns.reduce((max, t) => (test(t) ? Math.max(max, t.id) : max), 0);

/** The moment each phase opens with (the welcome plays over the curtain, before rehearsal: app/Curtain.tsx). */
const PHASE_MOMENT: Partial<Record<RDView['phase'], MomentName>> = {
  play: 'go',
  duelIntro: 'duel',
  duelResult: 'suspense',
  crown: 'crown',
};

/**
 * Cues for the room's audio device. `cameo` (the TV only) receives the figure or title card for
 * each moment; the sounds play wherever the room's audio is. When the Prince speaks is cast.ts's call.
 */
function useCues(view: RDView, room: string, cameo?: (cue: CameoCue) => void): void {
  const at = (name: MomentName) => {
    const cue = moment(name);
    if (cue) cameo?.(cue);
  };
  useSfxCue(view.phase, (p) => {
    const name = PHASE_MOMENT[p];
    if (name) at(name);
  });
  // A lost life. The duel's loser is announced after the suspense line, with the verdict on screen.
  const clock = useServerClock();
  const verdict = useRef<() => void>();
  useEffect(() => () => verdict.current?.(), []);
  useSfxCue(view.hit?.n, () => {
    const out = !!view.hit?.out;
    const land = (duel: boolean) => {
      play(out ? 'out' : 'hit');
      at(duel ? (out ? 'duelOut' : 'duelHit') : out ? 'out' : 'hit');
    };
    if (view.phase === 'duelResult') verdict.current = clock.at(clock.now() + SUSPENSE_MS, () => land(true));
    else land(false);
  });
  // Synth cues (sfx.ts), with a recorded effect layered on the landings and the golden sceptre.
  useRise(newest(view.turns, (t) => !t.golden), () => {
    play('land');
    at('land');
  });
  useRise(newest(view.turns, (t) => t.golden), () => {
    play('golden');
    at('golden');
  });
  useRise(newest(view.turns, (t) => !t.golden && !!t.result?.ok), () => play('obey'));
  useRise(newest(view.turns, (t) => t.golden && !!t.result?.ok), () => play('revive'));
  // The duel: a chime for each duellist who obeys all ten.
  const duel = view.duel;
  useRise(duel ? duel.id * 4 + Object.values(duel.finished).filter((f) => f.ok).length : 0, () => {
    if (duel && Object.values(duel.finished).some((f) => f.ok)) play('obey');
  });
}

// ---------- views ----------

function Player({ view, send, lobby, me }: PlayerProps<RDView, RDAction>) {
  useCues(view, lobby.code);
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
      return <Waiting view={view} lobby={lobby} me={me} />;
    }
    case 'duelIntro':
    case 'duel':
      if (!duel) return null;
      if (me === duel.a || me === duel.b) return <Duellist key={duel.id} duel={duel} view={view} send={send} lobby={lobby} me={me} />;
      if (hasTv(lobby)) return <LookUp lobby={lobby} words="Watch the duel" />;
      return <DuelReveal duel={duel} view={view} lobby={lobby} size="96px" />;
    case 'duelResult':
      return duel && <Outcome duel={duel} lobby={lobby} view={view} size="96px" />;
    default:
      return <Crown view={view} lobby={lobby} size="96px" />;
  }
}

/** A traced line, scaled into the move's 100 x 100 symbol so it sits over the dashed shape. */
function TraceEcho({ pts, aspect }: { pts: readonly number[]; aspect: number }) {
  if (pts.length < 4) return null;
  // On the pad's own proportions: its height is 1000, its width `aspect`.
  const xs = pts.filter((_, i) => i % 2 === 0).map((x) => (x * aspect) / 1000);
  const ys = pts.filter((_, i) => i % 2 === 1);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const scale = 86 / Math.max(x1 - x0, y1 - y0, 1);
  const dx = 50 - ((x0 + x1) / 2) * scale;
  const dy = 50 - ((y0 + y1) / 2) * scale;
  const points = xs.map((x, i) => `${Math.round(x * scale + dx)},${Math.round(ys[i] * scale + dy)}`).join(' ');
  return (
    <svg class="rd-trace" viewBox="0 0 100 100" aria-hidden="true">
      <polyline points={points} />
    </svg>
  );
}

/** Where the holder's finger went down (a ripple), and a swipe's streak, over the card. */
function TouchEcho({ touch, line }: { touch: NonNullable<Live['touch']>; line: boolean }) {
  return (
    <span key={touch.seq} class="rd-echo" aria-hidden="true">
      <i class="rd-ripple" style={{ left: `${touch.pts[0] / 10}%`, top: `${touch.pts[1] / 10}%` }} />
      {line && touch.pts.length > 2 && (
        <svg viewBox="0 0 1000 1000" preserveAspectRatio="none">
          <polyline points={pairs(touch.pts)} />
        </svg>
      )}
    </span>
  );
}

/** The time left for this move, drawn by CSS from the moment it began on the holder's phone. */
function Drain({ since, ms }: { since: number; ms: number }) {
  const clock = useServerClock();
  const paused = usePaused();
  const [delay] = useState(() => Math.round(since - moveTime(clock)));
  return (
    <span
      class="rd-drain rd-drain-tv"
      style={{ animationDuration: `${ms}ms`, animationDelay: `${delay}ms`, animationPlayState: paused ? 'paused' : 'running' }}
    />
  );
}

interface Chain {
  moves: readonly Move[];
  puzzles: readonly (Puzzle | null)[];
  windows: readonly number[];
}

function Spotlight({
  id,
  chain,
  golden,
  result,
  live,
  firstAt,
  view,
  lobby,
  big,
}: {
  id: string;
  chain: Chain;
  golden: boolean;
  /** Set once the chain is over: it stands for a moment before the sceptre moves on. */
  result: { ok: boolean } | null;
  live: Live;
  /** When the first move began, on moveTime. */
  firstAt: number;
  view: RDView;
  lobby: Lobby;
  big: boolean;
}) {
  const crowded = view.turns.length > 3;
  const at = live.n;
  const now = Math.min(at, chain.moves.length - 1);
  const move = chain.moves[now];
  const puzzle = chain.puzzles[now];
  const since = at === 0 ? firstAt : live.since;
  const touch = live.touch;
  const verdict = !result
    ? null
    : result.ok
      ? golden
        ? 'Back in!'
        : 'Obeyed!'
      : !golden && !(view.lives[id] > 0)
        ? 'Out!'
        : 'Missed!';
  const state = result ? (result.ok ? ' is-obeyed' : ' is-missed') : '';
  return (
    <div class={`rd-spot${puzzle && !result ? ' rd-spot-ask' : ''}${golden ? ' rd-golden' : ''}${state}`}>
      {golden && <span class="eyebrow rd-golden-tag">Golden sceptre</span>}
      <div class="rd-who">
        <Avatar name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={u(big ? 9 : crowded ? 5.5 : 7)} label />
        <Sceptre />
      </div>
      <Lives lives={view.lives[id]} of={view.startLives} />
      {result ? (
        <span class="rd-symbol" aria-hidden="true">
          {result.ok ? <Check strokeWidth={3} /> : <X strokeWidth={3} />}
        </span>
      ) : puzzle ? (
        <TileBoard puzzle={puzzle} hits={live.tiles?.n === now ? live.tiles.hits : []} />
      ) : (
        <MoveSymbol move={move}>{touch && touch.n === now && isTrace(move) && <TraceEcho pts={touch.pts} aspect={touch.aspect} />}</MoveSymbol>
      )}
      <p class="rd-word">{verdict ?? labelOf(move, puzzle)}</p>
      <Steps count={chain.moves.length} at={at} />
      {!result && touch && !puzzle && <TouchEcho touch={touch} line={!isTrace(move)} />}
      {!result && since !== null && <Drain key={now} since={since} ms={chain.windows[now]} />}
    </div>
  );
}

function Screen({ view, lobby }: ScreenProps<RDView>) {
  const live = useLive();
  const clock = useServerClock();
  const firstSeen = useFirstSeen(view.turns.map((t) => t.id));
  const [cameo, setCameo] = useState<CameoCue | null>(null);
  useCues(view, lobby.code, setCameo);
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
            <Spotlight
              key={t.id}
              id={t.holder}
              chain={t}
              golden={t.golden}
              result={t.result}
              live={live[stepKey(t.id, t.holder)] ?? NO_LIVE}
              firstAt={(firstSeen.get(t.id) ?? moveTime(clock)) + (t.golden ? GOLDEN_LEAD_MS : LEAD_MS)}
              view={view}
              lobby={lobby}
              big={big}
            />
          ))}
        </div>
        <ul class="rd-wall">
          {view.players.map((id) => {
            const turn = view.turns.find((t) => t.holder === id);
            const state = turn ? `is-holding${turn.golden ? ' is-golden' : ''}` : view.lives[id] > 0 ? '' : 'is-out';
            return (
              <li key={id} class={state}>
                <Avatar name={nameOf(lobby, id)} color={colorOf(lobby, id)} size={u(5)} label />
                <Lives lives={view.lives[id]} of={view.startLives} compact />
              </li>
            );
          })}
        </ul>
      </>
    );
  else if (view.phase === 'duelIntro' && duel) body = <DuelReveal duel={duel} view={view} lobby={lobby} size={u(16)} />;
  else if (view.phase === 'duel' && duel)
    body = (
      <div class="rd-spots rd-big">
        {[duel.a, duel.b].map((id) => (
          <Spotlight
            key={id}
            id={id}
            chain={duel}
            golden={false}
            result={duel.finished[id] ? { ok: duel.finished[id].ok } : null}
            live={live[stepKey(duel.id, id)] ?? NO_LIVE}
            firstAt={moveTime(clock, duel.goAt)}
            view={view}
            lobby={lobby}
            big
          />
        ))}
      </div>
    );
  else if (view.phase === 'duelResult' && duel) body = <Outcome duel={duel} lobby={lobby} view={view} size={u(16)} />;
  else body = <Crown view={view} lobby={lobby} size={u(18)} />;

  return (
    <section class="rd-screen">
      {body}
      <Cameo cue={cameo} preload={PRINCE_ART} />
    </section>
  );
}

const steps: HowSteps = [
  { icon: Pointer, text: 'Practise each move on your phone.' },
  { icon: Wand, text: 'Your turn? Do each move, fast.' },
  { icon: Heart, text: 'Last player with lives left wins.' },
];

/** What to do right now, per phase (ClientGameModule.now): the same words for everyone. */
const NOW: Record<RDView['phase'], string | null> = {
  rehearsal: 'Arm your sceptre on your phone, then try each move once.',
  countdown: 'Get ready. The sceptre is about to land.',
  play: 'Holding a sceptre? Do each move before time runs out, or lose a life.',
  duelIntro: 'The Royal Duel is next. The last two get the same moves at once.',
  duel: 'The last two do their moves at once. Everyone else watches.',
  duelResult: 'See how the duel went.',
  crown: 'See who takes the crown.',
  done: null,
};
/** A golden sceptre is on the table for all to see, and missing it costs nothing. */
const now = (view: RDView) =>
  view.phase === 'play' && view.turns.some((t) => t.golden) ? 'Holding a sceptre? Do each move in time. A miss costs a life. Gold wins one back.' : NOW[view.phase];

function Rules() {
  return (
    <RulesSheet
      story="King Mustard dropped the royal sceptre in the soup, and now it is far too hot to keep. Whoever holds it must obey my decrees, quickly, or give up a life!"
      how={[
        'Try each move once. Say yes to motion.',
        'When the sceptre lands on you, do each move as it appears.',
        'Trace shapes in one line, and read every “tap” and “spell” decree closely.',
        'Out of lives? The golden sceptre may find you: obey all five moves to come back with one life.',
        'The last two meet in the Royal Duel: ten moves each, at once, faster and faster.',
      ]}
      scoring={['One point, plus one for every guest you outlast.']}
      note="A wrong move or a slow one costs a life, but a poor shape can be drawn again while there’s time. Freeze means touch nothing and hold still. While three or more are still in, the golden sceptre visits guests who are out, first out first, once each at most."
    />
  );
}

export default { Player, Screen, Rules, steps, now, welcome: moment } satisfies ClientGameModule;
