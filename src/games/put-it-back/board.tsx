// The picture and everything drawn on it, in board units (1000 x 750): the coins, rings and pins
// scale with the board, so they stay true at any zoom. ZoomBoard is the phone's surface: tap or drag to
// place, and only the magnifier zooms.
import type { ComponentChildren, ComponentType, RefObject } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  Anchor,
  Apple,
  Axe,
  Banana,
  Bell,
  Bird,
  Bone,
  BookOpen,
  Bug,
  Carrot,
  Castle,
  Cat,
  Cherry,
  Cloud,
  Coffee,
  Crown,
  Dog,
  Drum,
  Egg,
  Feather,
  Fish,
  Flame,
  Gem,
  Ghost,
  Gift,
  Glasses,
  Hammer,
  Heart,
  Hourglass,
  IceCreamCone,
  Key,
  Lamp,
  Moon,
  Pointer,
  Puzzle,
  Rabbit,
  Sailboat,
  Scissors,
  Shield,
  Skull,
  Snail,
  Snowflake,
  Star,
  Sun,
  Sword,
  TreePine,
  Turtle,
  Umbrella,
  Wine,
  ZoomIn,
  ZoomOut,
  type LucideProps,
} from 'lucide-preact';
import { inkOn, initialOf } from '../../client/kit';
import feast from './backgrounds/feast.jpg';
import joust from './backgrounds/joust.jpg';
import village from './backgrounds/village.jpg';
import type { BackgroundId, IconId } from './content';
import { BOARD_H, BOARD_W, OBJECT_R, type Point } from './rules';

/** Only the chosen picture is ever requested; Plain White has none. */
export const ART: Record<BackgroundId, string | null> = { feast, joust, village, white: null };

const GLYPHS: Record<IconId, ComponentType<LucideProps>> = {
  key: Key,
  crown: Crown,
  anchor: Anchor,
  bell: Bell,
  heart: Heart,
  star: Star,
  moon: Moon,
  sun: Sun,
  cloud: Cloud,
  umbrella: Umbrella,
  fish: Fish,
  bird: Bird,
  cat: Cat,
  dog: Dog,
  rabbit: Rabbit,
  snail: Snail,
  turtle: Turtle,
  bug: Bug,
  feather: Feather,
  sailboat: Sailboat,
  tree: TreePine,
  apple: Apple,
  cherry: Cherry,
  carrot: Carrot,
  banana: Banana,
  egg: Egg,
  bone: Bone,
  icecream: IceCreamCone,
  goblet: Wine,
  mug: Coffee,
  scissors: Scissors,
  hammer: Hammer,
  axe: Axe,
  castle: Castle,
  sword: Sword,
  shield: Shield,
  gem: Gem,
  gift: Gift,
  book: BookOpen,
  lamp: Lamp,
  flame: Flame,
  hourglass: Hourglass,
  snowflake: Snowflake,
  glasses: Glasses,
  drum: Drum,
  skull: Skull,
  ghost: Ghost,
  puzzle: Puzzle,
};

interface Thing {
  icon: IconId;
  color: number;
}

const GLYPH = OBJECT_R * 1.25;

/** One object: its icon on a painted coin with a white rim, a dark edge and a shadow, on (0, 0). */
export function Coin({ icon, color }: Thing) {
  const Glyph = GLYPHS[icon];
  return (
    <g class={`pib-coin pib-c-${color}`}>
      <circle class="pib-coin-shadow" cy={6} r={OBJECT_R + 7} />
      <circle class="pib-coin-edge" r={OBJECT_R + 5} />
      <circle class="pib-coin-face" r={OBJECT_R - 1} />
      <Glyph class="pib-glyph" x={-GLYPH / 2} y={-GLYPH / 2} width={GLYPH} height={GLYPH} strokeWidth={2.4} />
    </g>
  );
}

/** The same coin outside the picture: a prompt, a result card. */
export function CoinIcon({ icon, color, size }: Thing & { size: string }) {
  const r = OBJECT_R + 14;
  return (
    <svg class="pib-coin-icon" style={{ width: size, height: size }} viewBox={`${-r} ${-r} ${2 * r} ${2 * r}`} aria-hidden="true">
      <Coin icon={icon} color={color} />
    </svg>
  );
}

/** A bet drawn around a marker, with a dark and a light edge so it reads on any picture. */
export function RingMark({ x, y, radius }: Point & { radius: number }) {
  return (
    <g class="pib-ring">
      <circle class="pib-ring-fill" cx={x} cy={y} r={radius} />
      <circle class="pib-line-dark" cx={x} cy={y} r={radius} />
      <circle class="pib-line-light" cx={x} cy={y} r={radius} />
    </g>
  );
}

/** How far a pin's head stands from the spot it marks: clear of the coin's icon. */
const PIN_HEAD = 65;
const PIN_PATH = 'M0 0L-11 -44A24 24 0 1 1 11 -44Z';

/**
 * A player's marker: a pin in their seat colour, its tip on the exact spot, so the object under a
 * good guess still shows. Near the top edge it hangs below the spot instead.
 */
export function Pin({ x, y, name, color, small }: Point & { name: string; color: string; small?: boolean }) {
  const flip = y < PIN_HEAD + 30 ? -1 : 1;
  return (
    <g transform={`translate(${x} ${y})${small ? ' scale(0.7)' : ''}`}>
      <g class="pib-pin">
        <path class="pib-pin-face" d={PIN_PATH} transform={`scale(1 ${flip})`} style={{ fill: color }} />
        <text class="pib-pin-letter" style={{ fill: inkOn(color) }} y={-PIN_HEAD * flip} dy="0.35em">
          {initialOf(name)}
        </text>
      </g>
    </g>
  );
}

export interface BoardProps {
  background: BackgroundId;
  label: string;
  /** SVG, in board units. */
  children?: ComponentChildren;
}

/** The whole picture at 4:3, never cropped, with `children` drawn over it. */
export function Board({ background, label, children }: BoardProps) {
  const art = ART[background];
  return (
    <div class="pib-board">
      {art && <img class="pib-art" src={art} alt="" draggable={false} />}
      <svg class="pib-layer" viewBox={`0 0 ${BOARD_W} ${BOARD_H}`} role="img" aria-label={label}>
        {children}
      </svg>
    </div>
  );
}

/** A finger that moved this far was panning or dragging, not tapping. */
const SLOP_PX = 10;
/** A tap this soon after a scroll only stops the glide. */
const GLIDE_MS = 120;
/** A dragged coin rides this far above a finger, which would otherwise hide it. */
const LIFT_PX = 44;

/**
 * Where a screen point falls on the picture, or null off its visible part. With `clamp`, the
 * nearest visible spot instead.
 */
export type Aim = (x: number, y: number, clamp?: boolean) => Point | null;

/**
 * Follows the pointer that went down in `e`. `move` gets how far it has travelled and the lift to
 * apply, once it has gone far enough to be a drag; `end` follows every release or cancel, told
 * whether a drag was let go.
 */
function drag(e: PointerEvent, move: (dx: number, dy: number, lift: number) => void, end?: (dropped: boolean) => void): void {
  const el = e.currentTarget as HTMLElement;
  const { pointerId, clientX: x0, clientY: y0 } = e;
  const lift = e.pointerType === 'touch' ? LIFT_PX : 0;
  let dragging = false;
  el.setPointerCapture(pointerId);
  const onMove = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    dragging ||= Math.hypot(ev.clientX - x0, ev.clientY - y0) > SLOP_PX;
    if (dragging) move(ev.clientX - x0, ev.clientY - y0, lift);
  };
  const onEnd = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerup', onEnd);
    el.removeEventListener('pointercancel', onEnd);
    end?.(dragging && ev.type === 'pointerup');
  };
  el.addEventListener('pointermove', onMove);
  el.addEventListener('pointerup', onEnd);
  el.addEventListener('pointercancel', onEnd);
}

/** Your object before it has a spot: drag it from here onto the picture. */
export function CoinTray({ icon, color, aim, onSpot }: Thing & { aim: RefObject<Aim>; onSpot(spot: Point): void }) {
  const [ghost, setGhost] = useState<Point | null>(null);
  const at = useRef<Point | null>(null);
  return (
    <>
      <button
        type="button"
        class="pib-tray"
        data-must-see=""
        aria-label="Drag your object onto the picture, or tap the picture where it was"
        onPointerDown={(e) => {
          const { clientX, clientY } = e;
          drag(
            e,
            (dx, dy, lift) => setGhost((at.current = { x: clientX + dx, y: clientY + dy - lift })),
            (dropped) => {
              setGhost(null);
              const spot = dropped && at.current && aim.current?.(at.current.x, at.current.y);
              if (spot) onSpot(spot);
            },
          );
        }}
      >
        <Pointer size={28} aria-hidden="true" />
        <CoinIcon icon={icon} color={color} size="44px" />
      </button>
      {ghost && (
        <span class="pib-ghost" style={{ left: ghost.x, top: ghost.y }}>
          <CoinIcon icon={icon} color={color} size="52px" />
        </span>
      )}
    </>
  );
}

export interface ZoomBoardProps extends BoardProps {
  /** Given: a tap picks a spot, and the marker can be dragged. */
  onSpot?(spot: Point): void;
  /** The viewer's marker: what dragging moves and the magnifier zooms in on. */
  marker?: Point | null;
  aim?: RefObject<Aim>;
}

/**
 * The phone's picture. Whole at first; the magnifier, and only it, zooms in and out. Zoomed,
 * native scrolling pans. Only the viewer's own presses move the zoom: a redraw keeps it and the
 * scroll where they are.
 */
export function ZoomBoard({ onSpot, marker, aim, ...board }: ZoomBoardProps) {
  const [zoom, setZoom] = useState<{ fx: number; fy: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const scrolledAt = useRef(0);
  const press = useRef<{ x: number; y: number; left: number; top: number; gliding: boolean } | null>(null);

  // Centre the zoomed picture, once per press of the magnifier.
  useLayoutEffect(() => {
    const el = scroller.current;
    const s = sheet.current;
    if (!el || !s) return;
    el.scrollLeft = zoom ? zoom.fx * s.offsetWidth - el.clientWidth / 2 : 0;
    el.scrollTop = zoom ? zoom.fy * s.offsetHeight - el.clientHeight / 2 : 0;
  }, [zoom]);

  const pointAt: Aim = (x, y, clamp) => {
    if (!scroller.current || !sheet.current) return null;
    const r = sheet.current.getBoundingClientRect();
    const v = scroller.current.getBoundingClientRect();
    const cx = Math.min(r.right, v.right, Math.max(r.left, v.left, x));
    const cy = Math.min(r.bottom, v.bottom, Math.max(r.top, v.top, y));
    if (!clamp && (cx !== x || cy !== y)) return null;
    return { x: Math.round(((cx - r.left) / r.width) * BOARD_W), y: Math.round(((cy - r.top) / r.height) * BOARD_H) };
  };
  if (aim) aim.current = onSpot ? pointAt : null;

  const tap = (e: MouseEvent) => {
    const el = scroller.current!;
    const p = press.current;
    press.current = null;
    if (p && (p.gliding || Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP_PX || Math.abs(el.scrollLeft - p.left) + Math.abs(el.scrollTop - p.top) > 3)) return;
    const spot = pointAt(e.clientX, e.clientY, true);
    if (spot) onSpot?.(spot);
  };

  /** The drag keeps the grip it started with, so the marker never jumps to the finger. */
  const grab = (e: PointerEvent) => {
    const r = sheet.current!.getBoundingClientRect();
    const x = r.left + (marker!.x / BOARD_W) * r.width;
    const y = r.top + (marker!.y / BOARD_H) * r.height;
    drag(e, (dx, dy, lift) => {
      if (press.current) press.current.gliding = true; // a drag is never also a tap
      const spot = pointAt(x + dx, y + dy - lift, true);
      if (spot) onSpot?.(spot);
    });
  };

  return (
    <div class={`pib-zoom${zoom ? ' is-zoomed' : ''}${onSpot ? ' is-placing' : ''}`}>
      <div
        class="pib-scroll"
        ref={scroller}
        onScroll={() => (scrolledAt.current = performance.now())}
        onPointerDown={(e) => {
          const el = e.currentTarget;
          press.current = {
            x: e.clientX,
            y: e.clientY,
            left: el.scrollLeft,
            top: el.scrollTop,
            gliding: performance.now() - scrolledAt.current < GLIDE_MS,
          };
        }}
      >
        <div class="pib-sheet" ref={sheet} onClick={tap}>
          <Board {...board} />
          {onSpot && marker && (
            <span class="pib-grab" style={{ left: `${(marker.x / BOARD_W) * 100}%`, top: `${(marker.y / BOARD_H) * 100}%` }} onPointerDown={grab} />
          )}
        </div>
      </div>
      {zoom ? (
        <button type="button" class="pib-zoom-btn" aria-label="Zoom out" onClick={() => setZoom(null)}>
          <ZoomOut size={26} strokeWidth={2.5} aria-hidden="true" />
        </button>
      ) : (
        <button
          type="button"
          class="pib-zoom-btn"
          aria-label="Zoom in"
          onClick={() => setZoom(marker ? { fx: marker.x / BOARD_W, fy: marker.y / BOARD_H } : { fx: 0.5, fy: 0.5 })}
        >
          <ZoomIn size={26} strokeWidth={2.5} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
