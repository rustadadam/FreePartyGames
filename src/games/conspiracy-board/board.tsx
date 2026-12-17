// Conspiracy Board visual components: Polaroids, corkboard web renderer,
// Cracked Cookbook-style ConnectBoard, and Put It Back-style ZoomMarkBoard.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import {
  ArrowUpRight,
  Circle,
  Hand,
  Link2,
  MoveDiagonal2,
  Pencil,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-preact';
import { StrokeView, type Drawing, type Stroke } from '../../client/kit';
import type { AssetMap } from '../../client/gameModule';
import type { CardEntry, EvidenceRef, PlacedClue } from './logic';
import { HOUSE_CARD_MAP, type CardShape } from './content';
import {
  BOARD_UNITS,
  CLUE_BASE_PCT,
  EDGE_LABEL_COUNT,
  LEAD_SPOT,
  MARKER_COLOR,
  MAX_EDGES,
  MAX_MARK_STROKES,
  SUSPECT_NODE,
  type BoardEdge,
  controlSpots,
  edgeLabelText,
  normalizeEdge,
  placeEdgeTags,
  reachableClueIndices,
} from './rules';

export function HouseSvgShape({ s }: { s: CardShape }) {
  if (s.t === 'circle') {
    return <circle cx={s.cx} cy={s.cy} r={s.r} fill={s.fill ?? 'none'} stroke={s.stroke} stroke-width={s.sw} />;
  }
  if (s.t === 'ellipse') {
    const tf = s.rot ? `rotate(${s.rot} ${s.cx} ${s.cy})` : undefined;
    return (
      <ellipse
        cx={s.cx}
        cy={s.cy}
        rx={s.rx}
        ry={s.ry}
        fill={s.fill ?? 'none'}
        stroke={s.stroke}
        stroke-width={s.sw}
        transform={tf}
      />
    );
  }
  if (s.t === 'rect') {
    const tf = s.rot ? `rotate(${s.rot} ${s.x + s.w / 2} ${s.y + s.h / 2})` : undefined;
    return (
      <rect
        x={s.x}
        y={s.y}
        width={s.w}
        height={s.h}
        rx={s.rx}
        fill={s.fill ?? 'none'}
        stroke={s.stroke}
        stroke-width={s.sw}
        transform={tf}
      />
    );
  }
  if (s.t === 'line') {
    return (
      <line x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} stroke={s.stroke} stroke-width={s.sw} stroke-linecap="round" />
    );
  }
  if (s.t === 'polygon') {
    const pts: string[] = [];
    for (let i = 0; i < s.pts.length; i += 2) pts.push(`${s.pts[i]},${s.pts[i + 1]}`);
    return (
      <polygon
        points={pts.join(' ')}
        fill={s.fill ?? 'none'}
        stroke={s.stroke}
        stroke-width={s.sw}
        stroke-linejoin="round"
      />
    );
  }
  return (
    <path
      d={s.d}
      fill={s.fill ?? 'none'}
      stroke={s.stroke}
      stroke-width={s.sw}
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  );
}

export function EvidencePhoto({
  evidence,
  assets,
}: {
  evidence: EvidenceRef;
  assets: AssetMap;
}) {
  if (evidence.kind === 'upload') {
    const src = assets[evidence.assetId];
    return (
      <div class="cb-photo-well">
        {typeof src === 'string' ? (
          <img class="cb-photo-img" src={src} alt="Uploaded evidence" draggable={false} />
        ) : (
          <div class="cb-photo-loading" aria-label="Loading evidence" />
        )}
      </div>
    );
  }
  const card = HOUSE_CARD_MAP[evidence.cardId];
  return (
    <div class="cb-photo-well">
      {card ? (
        <svg class="cb-house-svg" viewBox="0 0 100 100" role="img" aria-label={card.label} style={{ background: card.bg }}>
          {card.shapes.map((sh, i) => (
            <HouseSvgShape key={i} s={sh} />
          ))}
        </svg>
      ) : (
        <div class="cb-photo-loading" />
      )}
    </div>
  );
}

/** Polaroid frame motif: warm white border, thicker bottom chin, top pin or tape, optional stamp. */
export function EvidenceMedia({
  evidence,
  assets,
  caption,
  stamp,
  pin = 'pin',
  tilt = 0,
  class: cls,
}: {
  evidence: EvidenceRef;
  assets: AssetMap;
  caption?: string;
  stamp?: string;
  pin?: 'pin' | 'tape';
  tilt?: number;
  class?: string;
}) {
  const fallbackLabel = evidence.kind === 'house' ? HOUSE_CARD_MAP[evidence.cardId]?.label : undefined;
  const shownCaption = caption !== undefined ? caption : fallbackLabel;
  return (
    <figure class={`cb-polaroid${cls ? ` ${cls}` : ''}`} style={tilt ? { '--cb-tilt': `${tilt}deg` } : undefined}>
      <span class={pin === 'tape' ? 'cb-tape' : 'cb-pin'} aria-hidden="true" />
      <EvidencePhoto evidence={evidence} assets={assets} />
      {stamp && (
        <span class="cb-stamp" aria-label={stamp}>
          {stamp}
        </span>
      )}
      {shownCaption && <figcaption class="cb-chin">{shownCaption}</figcaption>}
    </figure>
  );
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const wrapDeg = (r: number) => ((((r + 180) % 360) + 360) % 360) - 180;

function clueStyle(c: { x: number; y: number; s: number; r: number }) {
  return {
    left: `${c.x / 10}%`,
    top: `${c.y / 10}%`,
    width: `${CLUE_BASE_PCT * c.s}%`,
    transform: `translate(-50%, -50%) rotate(${c.r}deg)`,
  };
}

function nodeAnchor(node: number, placed: readonly PlacedClue[]): { x: number; y: number } | null {
  if (node === SUSPECT_NODE) return { x: LEAD_SPOT.x, y: LEAD_SPOT.y - 45 };
  const c = placed.find((p) => p.idx === node);
  return c ? { x: c.x, y: c.y - 35 } : null;
}

/** A new string starts with a random phrase. (Client only: the server uses its own seeded rng.) */
export const randomEdgeLabel = (): number => Math.floor(Math.random() * EDGE_LABEL_COUNT);

/**
 * The paper tag on every string, reading "A <phrase> B", set beneath the Polaroids so it never hides a
 * photo or caption. With `onCycle` each tag is a button (40px tap area) that moves its string to the
 * next phrase. `focus` marks the tags still shown on a board too small to read them all (see ui.css).
 */
export function EdgeTags({
  edges,
  placed,
  onCycle,
  focus,
}: {
  edges: readonly BoardEdge[];
  placed: readonly PlacedClue[];
  onCycle?: (a: number, b: number) => void;
  focus?: ReadonlySet<string>;
}) {
  const spots = placeEdgeTags(edges, (n) => nodeAnchor(n, placed));
  return (
    <>
      {edges.map(([a, b, label], i) => {
        const at = spots[i];
        if (!at) return null;
        const style = { left: `${at.x / 10}%`, top: `${at.y / 10}%` };
        const text = edgeLabelText(label);
        const key = `${a}:${b}`;
        const cls = `cb-edge-tag${focus?.has(key) ? ' is-focus' : ''}`;
        return onCycle ? (
          <button
            key={key}
            type="button"
            class={`${cls} is-live`}
            style={style}
            aria-label={`String: ${text}. Tap for another phrase.`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => onCycle(a, b)}
          >
            <span class="cb-edge-paper">{text}</span>
          </button>
        ) : (
          <span key={key} class={cls} style={style}>
            <span class="cb-edge-paper">{text}</span>
          </span>
        );
      })}
    </>
  );
}

/** Read-only corkboard snapshot showing the Lead Suspect, placed clues, custom red strings, and optional red ink marks. */
export function CaseBoardStage({
  lead,
  hand,
  placed,
  edges,
  assets,
  markAsset,
  strokes,
  animateStrokes,
  unboxed,
  class: cls,
}: {
  lead: CardEntry;
  hand: CardEntry[];
  placed: PlacedClue[];
  edges: BoardEdge[];
  assets: AssetMap;
  markAsset?: string | null;
  strokes?: Stroke[];
  animateStrokes?: number | boolean;
  unboxed?: boolean;
  class?: string;
}) {
  const drawing = markAsset ? (assets[markAsset] as Drawing | undefined) : undefined;
  return (
    <div class={`cb-board-canvas${unboxed ? ' is-unboxed' : ''}${cls ? ` ${cls}` : ''}`}>
      <svg class="cb-board-strings" viewBox={`0 0 ${BOARD_UNITS} ${BOARD_UNITS}`} aria-hidden="true">
        {edges.map(([a, b]) => {
          const pA = nodeAnchor(a, placed);
          const pB = nodeAnchor(b, placed);
          if (!pA || !pB) return null;
          return (
            <line
              key={`${a}:${b}`}
              x1={pA.x}
              y1={pA.y}
              x2={pB.x}
              y2={pB.y}
              stroke="var(--cb-string)"
              stroke-width="6"
              stroke-linecap="round"
            />
          );
        })}
      </svg>
      <div
        class="cb-board-lead"
        style={{
          left: `${LEAD_SPOT.x / 10}%`,
          top: `${LEAD_SPOT.y / 10}%`,
        }}
      >
        <EvidenceMedia evidence={lead.photo} assets={assets} caption={lead.label} stamp="SUSPECT" pin="pin" tilt={-2} />
      </div>
      {placed.map((p) => {
        const card = hand[p.idx];
        if (!card) return null;
        return (
          <div key={p.idx} class="cb-board-clue" style={clueStyle(p)}>
            <EvidenceMedia evidence={card.photo} assets={assets} caption={card.label} pin={card.kind === 'person' ? 'pin' : 'tape'} />
          </div>
        );
      })}
      <EdgeTags edges={edges} placed={placed} />
      {(drawing || (strokes && strokes.length > 0)) && (
        <StrokeView
          drawing={drawing}
          strokes={strokes}
          aspect={1}
          paper="transparent"
          animate={animateStrokes}
          class="cb-board-strokes"
        />
      )}
    </div>
  );
}

// ---------- Step 3: Cracked Cookbook-style ConnectBoard ----------

export interface LiveClue extends PlacedClue {
  z: number;
}

const spot = (c: { left: number; top: number }) => ({ left: `${c.left}%`, top: `${c.top}%` });

function DragClue({
  st,
  card,
  assets,
  selected,
  unlinked,
  linkTarget,
  onSelect,
  onMove,
}: {
  st: LiveClue;
  card: CardEntry;
  assets: AssetMap;
  selected: boolean;
  unlinked: boolean;
  linkTarget: boolean;
  onSelect(): void;
  onMove(x: number, y: number): void;
}) {
  const down = (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (linkTarget) {
      onSelect();
      return;
    }
    const el = e.currentTarget as HTMLElement;
    const box = (el.parentElement as HTMLElement).getBoundingClientRect();
    const k = BOARD_UNITS / box.width;
    const from = { px: e.clientX, py: e.clientY, x: st.x, y: st.y };
    el.setPointerCapture(e.pointerId);
    onSelect();
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      onMove(clamp(Math.round(from.x + (ev.clientX - from.px) * k), 80, 920), clamp(Math.round(from.y + (ev.clientY - from.py) * k), 80, 920));
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  return (
    <div
      class={`cb-board-clue is-live${selected ? ' is-selected' : ''}${unlinked ? ' is-unlinked' : ''}${linkTarget ? ' is-link-target' : ''}`}
      style={{ ...clueStyle(st), zIndex: st.z }}
      tabIndex={0}
      role="button"
      aria-pressed={selected}
      aria-label={card.label}
      onPointerDown={down}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        onSelect();
      }}
    >
      <EvidenceMedia evidence={card.photo} assets={assets} caption={card.label} pin={card.kind === 'person' ? 'pin' : 'tape'} />
    </div>
  );
}

function Grip({
  st,
  at,
  board,
  onChange,
}: {
  st: LiveClue;
  at: { left: number; top: number };
  board: { current: HTMLElement | null };
  onChange(c: Partial<LiveClue>): void;
}) {
  const down = (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    const box = board.current!.getBoundingClientRect();
    const cx = box.left + (st.x / BOARD_UNITS) * box.width;
    const cy = box.top + (st.y / BOARD_UNITS) * box.height;
    const polar = (ev: PointerEvent) => ({
      d: Math.max(8, Math.hypot(ev.clientX - cx, ev.clientY - cy)),
      a: (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI,
    });
    const from = { ...polar(e), s: st.s, r: st.r };
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const now = polar(ev);
      onChange({
        s: Math.round(clamp(from.s * (now.d / from.d), 0.55, 2) * 100) / 100,
        r: Math.round(wrapDeg(from.r + now.a - from.a)),
      });
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  return (
    <button
      type="button"
      class="cb-grip"
      style={spot(at)}
      aria-label="Resize and rotate clue"
      onPointerDown={down}
    >
      <MoveDiagonal2 aria-hidden="true" size={20} strokeWidth={3} />
    </button>
  );
}

export function ConnectBoardEditor({
  lead,
  hand,
  placed,
  edges,
  onChange,
  assets,
  disabled,
}: {
  lead: CardEntry;
  hand: CardEntry[];
  placed: LiveClue[];
  edges: BoardEdge[];
  onChange(nextPlaced: LiveClue[], nextEdges: BoardEdge[]): void;
  assets: AssetMap;
  disabled?: boolean;
}) {
  const [selIdx, setSelIdx] = useState<number | null>(null);
  const [linkFrom, setLinkFrom] = useState<number | null>(null);
  const [tapped, setTapped] = useState<string | null>(null);
  const topZ = useRef(10);
  const boardRef = useRef<HTMLDivElement>(null);
  const picked = placed.find((p) => p.idx === selIdx) ?? null;
  const spots = picked ? controlSpots(picked) : null;
  const reached = reachableClueIndices(
    placed.map((p) => p.idx),
    edges,
  );

  const patch = (idx: number, change: Partial<LiveClue>) =>
    onChange(
      placed.map((p) => (p.idx === idx ? { ...p, ...change } : p)),
      edges,
    );

  const toggleEdge = (a: number, b: number) => {
    if (a === b) return;
    const [na, nb] = normalizeEdge(a, b);
    const exists = edges.some(([ea, eb]) => ea === na && eb === nb);
    if (exists) {
      onChange(
        placed,
        edges.filter(([ea, eb]) => !(ea === na && eb === nb)),
      );
    } else if (edges.length < MAX_EDGES) {
      onChange(placed, [...edges, [na, nb, randomEdgeLabel()]]);
    }
  };

  const cycleEdge = (a: number, b: number) => {
    setTapped(`${a}:${b}`);
    onChange(
      placed,
      edges.map((e) => (e[0] === a && e[1] === b ? ([a, b, (e[2] + 1) % EDGE_LABEL_COUNT] as BoardEdge) : e)),
    );
  };
  // On a board too small to read every tag, only these stay: the last tapped string and the selected card's.
  const focus = new Set(edges.filter(([a, b]) => selIdx !== null && (a === selIdx || b === selIdx)).map(([a, b]) => `${a}:${b}`));
  if (tapped) focus.add(tapped);

  const selectNode = (node: number) => {
    if (disabled) return;
    if (linkFrom !== null) {
      if (linkFrom !== node) toggleEdge(linkFrom, node);
      setLinkFrom(null);
      return;
    }
    if (node === SUSPECT_NODE) {
      setSelIdx(null);
      return;
    }
    setSelIdx(node);
    patch(node, { z: ++topZ.current });
  };

  const remove = () => {
    if (selIdx === null) return;
    onChange(
      placed.filter((p) => p.idx !== selIdx),
      edges.filter(([a, b]) => a !== selIdx && b !== selIdx),
    );
    setSelIdx(null);
    setLinkFrom(null);
  };

  return (
    <div class="cb-connect-wrap">
      <div
        ref={boardRef}
        class="cb-board-canvas cb-connect-board"
        role="group"
        aria-label={`Conspiracy board for ${lead.label}`}
        onPointerDown={() => {
          setSelIdx(null);
          setLinkFrom(null);
        }}
      >
        <svg class="cb-board-strings" viewBox={`0 0 ${BOARD_UNITS} ${BOARD_UNITS}`}>
          {edges.map(([a, b]) => {
            const pA = nodeAnchor(a, placed);
            const pB = nodeAnchor(b, placed);
            if (!pA || !pB) return null;
            return (
              <g key={`${a}:${b}`}>
                <line
                  x1={pA.x}
                  y1={pA.y}
                  x2={pB.x}
                  y2={pB.y}
                  stroke="var(--cb-string)"
                  stroke-width="6"
                  stroke-linecap="round"
                />
                {!disabled && (
                  <line
                    x1={pA.x}
                    y1={pA.y}
                    x2={pB.x}
                    y2={pB.y}
                    stroke="transparent"
                    stroke-width="28"
                    class="cb-edge-hit"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      cycleEdge(a, b);
                    }}
                  />
                )}
              </g>
            );
          })}
        </svg>
        <div
          class={`cb-board-lead${linkFrom !== null ? ' is-link-target' : ''}`}
          style={{
            left: `${LEAD_SPOT.x / 10}%`,
            top: `${LEAD_SPOT.y / 10}%`,
          }}
          onPointerDown={(e) => {
            if (linkFrom === null) return;
            e.stopPropagation();
            selectNode(SUSPECT_NODE);
          }}
        >
          <EvidenceMedia evidence={lead.photo} assets={assets} caption={lead.label} stamp="SUSPECT" pin="pin" tilt={-2} />
        </div>
        {placed.map((p) => {
          const card = hand[p.idx];
          if (!card) return null;
          return (
            <DragClue
              key={p.idx}
              st={p}
              card={card}
              assets={assets}
              selected={!disabled && p.idx === selIdx}
              unlinked={!reached.has(p.idx)}
              linkTarget={!disabled && linkFrom !== null && linkFrom !== p.idx}
              onSelect={() => selectNode(p.idx)}
              onMove={(x, y) => !disabled && patch(p.idx, { x, y })}
            />
          );
        })}
        <EdgeTags edges={edges} placed={placed} onCycle={disabled ? undefined : cycleEdge} focus={focus} />
        {!disabled && picked && spots && (
          <div class="cb-clue-controls">
            <button
              type="button"
              class="cb-clue-x"
              style={spot(spots.remove)}
              aria-label={`Remove ${hand[picked.idx]?.label ?? 'clue'}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={remove}
            >
              <X aria-hidden="true" size={20} strokeWidth={3.5} />
            </button>
            <button
              type="button"
              class={`cb-clue-link${linkFrom === picked.idx ? ' is-active' : ''}`}
              style={spot(spots.link)}
              aria-label="Connect red string to another card"
              aria-pressed={linkFrom === picked.idx}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => setLinkFrom((cur) => (cur === picked.idx ? null : picked.idx))}
            >
              <Link2 aria-hidden="true" size={20} strokeWidth={2.5} />
            </button>
            <Grip key={picked.idx} st={picked} at={spots.grip} board={boardRef} onChange={(c) => patch(picked.idx, c)} />
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Step 4A: Put It Back-style ZoomMarkBoard ----------

type DrawTool = 'pen' | 'circle' | 'arrow' | 'pan';

function buildCircleStroke(x0: number, y0: number, x1: number, y1: number, w: number): Stroke {
  const cx = Math.round((x0 + x1) / 2);
  const cy = Math.round((y0 + y1) / 2);
  const r = Math.max(36, Math.round(Math.hypot(x1 - x0, y1 - y0) / 2));
  const p: number[] = [];
  const segs = 20;
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    p.push(clamp(Math.round(cx + Math.cos(a) * r), 0, BOARD_UNITS), clamp(Math.round(cy + Math.sin(a) * r), 0, BOARD_UNITS));
  }
  return { c: MARKER_COLOR, w, p };
}

function buildArrowStroke(x0: number, y0: number, x1: number, y1: number, w: number): Stroke {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy);
  if (len < 20) return { c: MARKER_COLOR, w, p: [x0, y0, x0 + 60, y0 - 40] };
  const ang = Math.atan2(dy, dx);
  const head = Math.min(85, Math.max(36, len * 0.28));
  const leftX = clamp(Math.round(x1 - head * Math.cos(ang - 0.5)), 0, BOARD_UNITS);
  const leftY = clamp(Math.round(y1 - head * Math.sin(ang - 0.5)), 0, BOARD_UNITS);
  const rightX = clamp(Math.round(x1 - head * Math.cos(ang + 0.5)), 0, BOARD_UNITS);
  const rightY = clamp(Math.round(y1 - head * Math.sin(ang + 0.5)), 0, BOARD_UNITS);
  return {
    c: MARKER_COLOR,
    w,
    p: [x0, y0, x1, y1, leftX, leftY, x1, y1, rightX, rightY],
  };
}

export function ZoomMarkBoard({
  lead,
  hand,
  placed,
  edges,
  assets,
  strokes,
  onChange,
  disabled,
}: {
  lead: CardEntry;
  hand: CardEntry[];
  placed: PlacedClue[];
  edges: BoardEdge[];
  assets: AssetMap;
  strokes: Stroke[];
  onChange(next: Stroke[]): void;
  disabled?: boolean;
}) {
  const [zoomed, setZoomed] = useState(false);
  const [tool, setTool] = useState<DrawTool>('pen');
  const [width, setWidth] = useState<number>(12);
  const [live, setLive] = useState<Stroke | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = scroller.current;
    const s = sheet.current;
    if (!el || !s) return;
    if (zoomed) {
      el.scrollLeft = Math.max(0, (s.offsetWidth - el.clientWidth) / 2);
      el.scrollTop = Math.max(0, (s.offsetHeight - el.clientHeight) / 2);
    } else {
      el.scrollLeft = 0;
      el.scrollTop = 0;
      if (tool === 'pan') setTool('pen');
    }
  }, [zoomed]);

  const toBoard = (clientX: number, clientY: number): [number, number] => {
    const r = sheet.current!.getBoundingClientRect();
    const x = clamp(Math.round(((clientX - r.left) / r.width) * BOARD_UNITS), 0, BOARD_UNITS);
    const y = clamp(Math.round(((clientY - r.top) / r.height) * BOARD_UNITS), 0, BOARD_UNITS);
    return [x, y];
  };

  const activeTool: DrawTool = zoomed ? tool : tool === 'pan' ? 'pen' : tool;
  const canDraw = !disabled && activeTool !== 'pan' && strokes.length < MAX_MARK_STROKES;

  const onDown = (e: PointerEvent) => {
    if (!canDraw) return;
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const [x0, y0] = toBoard(e.clientX, e.clientY);
    const startTool = activeTool;
    let cur: Stroke =
      startTool === 'pen'
        ? { c: MARKER_COLOR, w: width, p: [x0, y0] }
        : startTool === 'circle'
          ? buildCircleStroke(x0, y0, x0 + 40, y0 + 40, width)
          : buildArrowStroke(x0, y0, x0 + 50, y0 - 30, width);
    setLive(cur);

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const [x, y] = toBoard(ev.clientX, ev.clientY);
      if (startTool === 'pen') {
        const lp = cur.p;
        const lx = lp[lp.length - 2];
        const ly = lp[lp.length - 1];
        if (Math.hypot(x - lx, y - ly) < 8) return;
        cur = { ...cur, p: [...lp, x, y] };
      } else if (startTool === 'circle') {
        cur = buildCircleStroke(x0, y0, x, y, width);
      } else {
        cur = buildArrowStroke(x0, y0, x, y, width);
      }
      setLive(cur);
    };

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      setLive(null);
      if (cur.p.length >= 4 || startTool !== 'pen') {
        const finalStroke =
          cur.p.length === 2 ? { ...cur, p: [cur.p[0], cur.p[1], cur.p[0] + 2, cur.p[1] + 2] } : cur;
        onChange([...strokes, finalStroke]);
      }
    };

    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  };

  const shownStrokes = live ? [...strokes, live] : strokes;

  return (
    <div class="cb-zoom-wrap">
      <div class={`cb-zoom${zoomed ? ' is-zoomed' : ''}`}>
        <div class="cb-zoom-scroll" ref={scroller}>
          <div
            ref={sheet}
            class={`cb-zoom-sheet${activeTool === 'pan' ? ' is-pan' : ' is-draw'}`}
            onPointerDown={onDown}
          >
            <CaseBoardStage lead={lead} hand={hand} placed={placed} edges={edges} assets={assets} strokes={shownStrokes} />
          </div>
        </div>
        <button
          type="button"
          class="cb-zoom-btn"
          aria-label={zoomed ? 'Zoom out to whole board' : 'Zoom in to draw details'}
          aria-pressed={zoomed}
          onClick={() => setZoomed((z) => !z)}
        >
          {zoomed ? <ZoomOut size={22} aria-hidden="true" /> : <ZoomIn size={22} aria-hidden="true" />}
        </button>
      </div>
      {!disabled && (
        <div class="cb-mark-tools" role="toolbar" aria-label="Marker tools">
          <button
            type="button"
            class={`cb-tool-btn${activeTool === 'pen' ? ' is-on' : ''}`}
            aria-label="Freehand red marker"
            aria-pressed={activeTool === 'pen'}
            onClick={() => setTool('pen')}
          >
            <Pencil size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            class={`cb-tool-btn${activeTool === 'circle' ? ' is-on' : ''}`}
            aria-label="Draw red circle"
            aria-pressed={activeTool === 'circle'}
            onClick={() => setTool('circle')}
          >
            <Circle size={18} aria-hidden="true" />
          </button>
          <button
            type="button"
            class={`cb-tool-btn${activeTool === 'arrow' ? ' is-on' : ''}`}
            aria-label="Draw red arrow"
            aria-pressed={activeTool === 'arrow'}
            onClick={() => setTool('arrow')}
          >
            <ArrowUpRight size={18} aria-hidden="true" />
          </button>
          {zoomed && (
            <button
              type="button"
              class={`cb-tool-btn${activeTool === 'pan' ? ' is-on' : ''}`}
              aria-label="Pan around zoomed board"
              aria-pressed={activeTool === 'pan'}
              onClick={() => setTool('pan')}
            >
              <Hand size={18} aria-hidden="true" />
            </button>
          )}
          <span class="cb-tool-sep" aria-hidden="true" />
          <button
            type="button"
            class={`cb-tool-btn cb-w-btn${width === 12 ? ' is-on' : ''}`}
            aria-label="Thin marker"
            aria-pressed={width === 12}
            onClick={() => setWidth(12)}
          >
            <span class="cb-w-dot is-thin" />
          </button>
          <button
            type="button"
            class={`cb-tool-btn cb-w-btn${width === 22 ? ' is-on' : ''}`}
            aria-label="Thick marker"
            aria-pressed={width === 22}
            onClick={() => setWidth(22)}
          >
            <span class="cb-w-dot is-thick" />
          </button>
          <button
            type="button"
            class="cb-tool-btn"
            aria-label="Undo last mark"
            disabled={strokes.length === 0}
            onClick={() => onChange(strokes.slice(0, -1))}
          >
            <Undo2 size={18} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
