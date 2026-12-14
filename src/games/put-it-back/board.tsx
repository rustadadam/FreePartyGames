// The picture and everything drawn on it, in board units (1000 x 750): the coins, rings and pins
// scale with the board, so they stay true at any zoom. ZoomBoard is the phone's two-tap surface.
import type { ComponentChildren, ComponentType } from 'preact';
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

/** A finger that moved this far was panning, not tapping. */
const SLOP_PX = 10;
/** A tap this soon after a scroll only stops the glide. */
const GLIDE_MS = 120;

/**
 * The phone's picture. Whole at first; a tap zooms into that area, where native scrolling pans
 * and (with `onSpot`) a second tap picks the exact spot. The magnifier zooms back out. Only the
 * viewer's own taps move the zoom: a redraw keeps it and the scroll where they are.
 */
export function ZoomBoard({ onSpot, onZoom, ...board }: BoardProps & { onSpot?(spot: Point): void; onZoom?(zoomed: boolean): void }) {
  const [zoom, setZoom] = useState<{ fx: number; fy: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const scrolledAt = useRef(0);
  const press = useRef<{ x: number; y: number; left: number; top: number; gliding: boolean } | null>(null);

  // Centre the zoomed picture on the tapped area, once.
  useLayoutEffect(() => {
    onZoom?.(!!zoom);
    const el = scroller.current;
    const s = sheet.current;
    if (!el || !s) return;
    el.scrollLeft = zoom ? zoom.fx * s.offsetWidth - el.clientWidth / 2 : 0;
    el.scrollTop = zoom ? zoom.fy * s.offsetHeight - el.clientHeight / 2 : 0;
  }, [zoom]);

  const tap = (e: MouseEvent) => {
    const el = scroller.current!;
    const p = press.current;
    press.current = null;
    if (p && (p.gliding || Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP_PX || Math.abs(el.scrollLeft - p.left) + Math.abs(el.scrollTop - p.top) > 3)) return;
    const r = sheet.current!.getBoundingClientRect();
    const fx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const fy = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    if (!zoom) setZoom({ fx, fy });
    else onSpot?.({ x: Math.round(fx * BOARD_W), y: Math.round(fy * BOARD_H) });
  };

  return (
    <div class={`pib-zoom${zoom ? ' is-zoomed' : ''}`}>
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
        </div>
      </div>
      {zoom ? (
        <button type="button" class="pib-zoom-btn" aria-label="Zoom out" onClick={() => setZoom(null)}>
          <ZoomOut size={26} strokeWidth={2.5} aria-hidden="true" />
        </button>
      ) : (
        <button type="button" class="pib-zoom-btn" aria-label="Zoom in" onClick={() => setZoom({ fx: 0.5, fy: 0.5 })}>
          <ZoomIn size={26} strokeWidth={2.5} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
