// Cracked Cookbook UI. Motif: recipe index cards with a torn strip of tape, and props that
// become die-cut stickers (white outline, soft shadow) on a plate. Everything comes from the kit
// (src/client/kit) and the sub-palette; names and colors come from `lobby`, views carry ids.
import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import { Check, MoveDiagonal2, Palette, Pencil, X } from 'lucide-preact';
import {
  Avatar,
  DEFAULT_COLORS,
  DoneWall,
  DrawingCanvas,
  KeepsakeButton,
  LookUp,
  PlayerChip,
  PointsNote,
  RevealStage,
  RoundDots,
  RulesSheet,
  StrokeView,
  Timer,
  playerOf,
  sfx,
  u,
  useAssets,
  useDraft,
  useServerNow,
  useSfxCount,
  useSfxCue,
  type Drawing,
  type Stroke,
} from '../../client/kit';
import type { AssetMap, ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import { hostPlayer, hostScreen } from '../../client/cast/withHost';
import { useHost } from './cast';
import type { Lobby } from '../../shared/types';
// Type-only imports from logic.ts: a value import would pull zod and the game logic into this chunk.
import type { CookAction, CookView, DishResult, DishView, FavoriteProp, PointsLine, Sticker } from './logic';
import { MAX_STICKERS, NAME_MAX, PROP_PTS, RANK_SLOTS, STICKER_BASE_PCT, TITLE_MAX, VOTE_MS, ceremonyDelays, controlSpots } from './rules';
import { dishKeepsake, withOutline } from './keepsake';
import { play } from './sfx';
import './ui.css';

type Pantry = CookView['pantry'];
/** Ink without white: white would vanish into the sticker outline. */
const INK = DEFAULT_COLORS.filter((c) => c.toLowerCase() !== '#ffffff');
const ORDINAL = ['1st', '2nd', '3rd'];

// ------------------------------------------------------------------ shared bits

function Art({ asset, assets, outline, label }: { asset: string | null | undefined; assets: AssetMap; outline?: boolean; label: string }) {
  const d = asset ? (assets[asset] as Drawing | undefined) : undefined;
  return <StrokeView drawing={d && outline ? withOutline(d) : d} paper="transparent" label={label} class="cc-art" />;
}

function stickerStyle(st: Sticker) {
  return {
    left: `${st.x / 10}%`,
    top: `${st.y / 10}%`,
    width: `${STICKER_BASE_PCT * st.s}%`,
    transform: `translate(-50%, -50%) rotate(${st.r}deg)`,
  };
}

/** A dish: the plate with its stickers on top. */
function DishPlate({ dish, pantry, assets }: { dish: DishView; pantry: Pantry; assets: AssetMap }) {
  return (
    <div class="cc-plate" role="img" aria-label={`${dish.title} with ${dish.stickers.length} props`}>
      {dish.stickers.map((st, i) => (
        <span key={i} class="cc-sticker" style={stickerStyle(st)}>
          <Art asset={pantry[st.p]?.asset} assets={assets} outline label={pantry[st.p]?.name ?? 'Prop'} />
        </span>
      ))}
    </div>
  );
}

/** Grid dimensions for a wall of `n` cards on a wide TV stage (~2.2:1): maximizes card size. */
function wallLayout(n: number): { cols: number; rows: number } {
  let best = { cols: 1, rows: Math.max(1, n), score: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const score = Math.min(2.2 / cols, 1 / rows);
    if (score > best.score) best = { cols, rows, score };
  }
  return { cols: best.cols, rows: best.rows };
}

/** The pantry: every prop so far as a taped index card with its title at the bottom. */
function PantryWall({ pantry, assets, class: cls, fill }: { pantry: Pantry; assets: AssetMap; class?: string; fill?: boolean }) {
  if (!pantry.length) return null;
  const { cols, rows } = wallLayout(pantry.length);
  return (
    <ul
      class={`cc-wall${cls ? ` ${cls}` : ''}`}
      aria-label="Pantry"
      style={fill ? { '--cols': cols, '--rows': rows } : undefined}
    >
      {[...pantry].reverse().map((p) => (
        <li key={p.id} class="cc-cell" title={p.name}>
          <div class="cc-card" style={{ '--tilt': `${((p.id * 37) % 7) - 3}deg` }}>
            <Art asset={p.asset} assets={assets} label={p.name} />
            <span class="cc-card-name">{p.name}</span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Who has handed in their work: the players who are not in `view.waiting` light up with a check. */
function DoneBy({ view, lobby, size, named }: { view: CookView; lobby: Lobby; size?: string; named?: boolean }) {
  const ids = view.active;
  return <DoneWall lobby={lobby} ids={ids} done={ids.filter((id) => !view.waiting.includes(id))} size={size} named={named} class="cc-done-wall" />;
}

function phaseTotal(view: CookView): number {
  return view.phase === 'draw' ? view.drawMs : view.phase === 'cook' ? view.cookMs : VOTE_MS;
}

function phaseLabel(v: CookView): ComponentChildren {
  if (v.phase === 'draw') return <RoundDots round={v.round} rounds={v.rounds} noun="Drawing" />;
  if (v.phase === 'cook') return 'Plate your dish';
  if (v.phase === 'vote') return 'Taste test';
  return 'The menu!';
}

/** The phases players act in (they have a clock). The reveal and the end run on the TV's clock. */
const isOpen = (v: CookView) => v.phase === 'draw' || v.phase === 'cook' || v.phase === 'vote';

/** Sound (room audio device only): a tick per drawing and vote in; a service bell per dish in. */
function useCookCues(view: CookView) {
  const done = isOpen(view) ? Math.max(0, view.active.length - view.waiting.length) : 0;
  useSfxCount(done, view.phase === 'cook' ? () => play('serve', { vol: 0.6 }) : 'lockIn');
}

function Bar({ view, size }: { view: CookView; size?: 'm' | 'l' }) {
  return (
    <div class="g-spread cc-bar">
      <span class="cc-tape eyebrow">{phaseLabel(view)}</span>
      {isOpen(view) && <Timer deadline={view.deadline} total={phaseTotal(view)} size={size} />}
    </div>
  );
}

function assetIds(v: CookView): string[] {
  return v.pantry.map((p) => p.asset);
}

// ------------------------------------------------------------------ phone: drawing a prop

/** The one-line ask at the top of a working page: what to do, and the clock. */
function Ask({ eyebrow, text, deadline, total, class: cls }: { eyebrow: ComponentChildren; text: string; deadline: number | null; total: number; class?: string }) {
  return (
    <div class={`cc-order-line${cls ? ` ${cls}` : ''}`}>
      <p class="cc-order-text">
        <span class="eyebrow">{eyebrow}</span>
        <b>{text}</b>
      </p>
      <Timer deadline={deadline} total={total} />
    </div>
  );
}

/**
 * Naming is a page of its own (docs/DESIGN.md, "The main thing is the main thing"): the field never
 * shares a page with the work it names. Shared by the drawing and the dish.
 */
function NameStep(props: {
  ask: ComponentChildren;
  heading: string;
  value: string;
  placeholder: string;
  max: number;
  onInput(v: string): void;
  onSubmit(): void;
  submitLabel: string;
  onBack(): void;
  backLabel: string;
}) {
  return (
    <section class="cc-phone cc-naming">
      {props.ask}
      <form
        class="cc-name-step"
        onSubmit={(e) => {
          e.preventDefault();
          props.onSubmit();
        }}
      >
        <label class="field">
          <span class="cc-name-prompt">{props.heading}</span>
          <input
            class="input"
            autoFocus
            value={props.value}
            placeholder={props.placeholder}
            maxLength={props.max}
            enterKeyHint="done"
            onInput={(e) => props.onInput((e.target as HTMLInputElement).value)}
          />
        </label>
        <button type="submit" class="btn btn-primary btn-block" data-must-see>
          {props.submitLabel}
        </button>
        <button type="button" class="btn btn-block" onClick={props.onBack}>
          {props.backLabel}
        </button>
      </form>
    </section>
  );
}

function DrawProp({ view, send }: { view: CookView; send(a: CookAction): void }) {
  const prompt = view.you?.prompt ?? 'Mystery item';
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  // Starts empty: the prompt is the placeholder, and an empty name is the prompt (the server
  // falls back to it too, see submitProp), so an untouched name is still the prompt.
  const [name, setName] = useState('');
  const [naming, setNaming] = useState(false);
  const submit = () => strokes.length && send({ type: 'prop', strokes, name: name.trim() || prompt, round: view.round });
  // Half a drawing is still a drawing: it is saved when the page hides and just before time is up,
  // including while naming (strokes and name both live here, above the two steps).
  useDraft({ strokes, name }, (d) => send({ type: 'draft', strokes: d.strokes, name: d.name.trim() || prompt, round: view.round }), {
    deadline: view.deadline,
    isEmpty: (d) => d.strokes.length === 0,
  });
  const ask = <Ask class="cc-ask" eyebrow={<RoundDots round={view.round} rounds={view.rounds} noun="Drawing" />} text={prompt} deadline={view.deadline} total={view.drawMs} />;
  if (naming) {
    return (
      <NameStep
        ask={ask}
        heading="Give your drawing a name"
        value={name}
        placeholder={prompt}
        max={NAME_MAX}
        onInput={setName}
        onSubmit={submit}
        submitLabel={`Submit “${name.trim() || prompt}”`}
        onBack={() => setNaming(false)}
        backLabel="Back to drawing"
      />
    );
  }
  return (
    <section class="cc-phone cc-draw">
      {ask}
      <DrawingCanvas class="cc-draw-canvas" strokes={strokes} onChange={setStrokes} colors={INK} aspect={1} label={`Drawing of ${prompt}`} />
      <div class="cc-dock">
        <button type="button" class="btn btn-primary btn-block" disabled={!strokes.length} onClick={() => setNaming(true)} data-must-see>
          Done drawing
        </button>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ phone: composing a dish

interface Placed extends Sticker {
  uid: number;
  /** Stacking order: the last one touched is on top. */
  z: number;
}
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const wrapDeg = (r: number) => ((((r + 180) % 360) + 360) % 360) - 180;
const toStickers = (placed: Placed[]): Sticker[] =>
  [...placed]
    .sort((a, b) => a.z - b.z)
    .map(({ p, x, y, s, r }) => ({ p, x: Math.round(x), y: Math.round(y), s: Math.round(s * 100) / 100, r: Math.round(r) }));

function DragSticker(props: {
  st: Placed;
  pantry: Pantry;
  assets: AssetMap;
  selected: boolean;
  onSelect(): void;
  onMove(x: number, y: number): void;
}) {
  const { st, pantry, assets, selected } = props;
  const down = (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    const box = (el.parentElement as HTMLElement).getBoundingClientRect();
    const k = 1000 / box.width;
    const from = { px: e.clientX, py: e.clientY, x: st.x, y: st.y };
    el.setPointerCapture(e.pointerId);
    props.onSelect();
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      props.onMove(clamp(from.x + (ev.clientX - from.px) * k, 0, 1000), clamp(from.y + (ev.clientY - from.py) * k, 0, 1000));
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
    <span
      class={`cc-sticker is-live${selected ? ' is-selected' : ''}`}
      style={{ ...stickerStyle(st), zIndex: st.z }}
      tabIndex={0}
      role="button"
      aria-pressed={selected}
      aria-label={pantry[st.p]?.name ?? 'Prop'}
      onPointerDown={down}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        props.onSelect();
      }}
    >
      <Art asset={pantry[st.p]?.asset} assets={assets} outline label={pantry[st.p]?.name ?? 'Prop'} />
    </span>
  );
}

/** A control's place on the plate, as CSS percentages. */
const spot = (c: { left: number; top: number }) => ({ left: `${c.left}%`, top: `${c.top}%` });

/**
 * The corner handle: drag it and the prop scales and turns around its centre together. How far the
 * finger is from the centre sets the size; its angle sets the turn.
 */
function Grip({ st, plate, onChange }: { st: Placed; plate: { current: HTMLElement | null }; onChange(c: Partial<Placed>): void }) {
  const down = (e: PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    const box = plate.current!.getBoundingClientRect();
    const cx = box.left + (st.x / 1000) * box.width;
    const cy = box.top + (st.y / 1000) * box.height;
    const polar = (ev: PointerEvent) => ({ d: Math.max(8, Math.hypot(ev.clientX - cx, ev.clientY - cy)), a: (Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180) / Math.PI });
    const from = { ...polar(e), s: st.s, r: st.r };
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      const now = polar(ev);
      onChange({ s: clamp(from.s * (now.d / from.d), 0.3, 3), r: wrapDeg(from.r + now.a - from.a) });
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
  const key = (e: KeyboardEvent) => {
    const turn = e.key === 'ArrowLeft' ? -10 : e.key === 'ArrowRight' ? 10 : 0;
    const grow = e.key === 'ArrowUp' ? 1.1 : e.key === 'ArrowDown' ? 1 / 1.1 : 1;
    if (!turn && grow === 1) return;
    e.preventDefault();
    onChange({ s: clamp(st.s * grow, 0.3, 3), r: wrapDeg(st.r + turn) });
  };
  return (
    <button type="button" class="cc-grip" style={spot(controlSpots(st).grip)} aria-label="Resize and turn" onPointerDown={down} onKeyDown={key}>
      <MoveDiagonal2 aria-hidden="true" strokeWidth={3} />
    </button>
  );
}

/** Props only: the cook titles the dish inline, places other players' drawings on the plate, and serves. */
function Compose({ view, send, assets }: { view: CookView; send(a: CookAction): void; assets: AssetMap }) {
  const you = view.you!;
  const hand = you.hand;
  const meal = you.meal ?? 'Dish';
  const [placed, setPlaced] = useState<Placed[]>([]);
  const [title, setTitle] = useState('');
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleHint, setTitleHint] = useState(false);
  const [sel, setSel] = useState<number | null>(null);
  const next = useRef(1);
  const top = useRef(1);
  const plate = useRef<HTMLDivElement>(null);
  const picked = placed.find((p) => p.uid === sel) ?? null;

  const serve = () => {
    if (!placed.length) return;
    const clean = title.trim();
    if (!clean) {
      setTitleHint(true);
      return;
    }
    send({ type: 'dish', stickers: toStickers(placed), title: clean });
  };
  // Half a dish is still a dish: it is saved when the page hides and just before time is up.
  useDraft(
    { stickers: toStickers(placed), title },
    (d) => send({ type: 'draft', stickers: d.stickers, title: d.title.trim() || meal }),
    { deadline: view.deadline, isEmpty: (d) => d.stickers.length === 0 },
  );

  const patch = (uid: number, change: Partial<Placed>) => setPlaced((ps) => ps.map((p) => (p.uid === uid ? { ...p, ...change } : p)));
  /** Picking a prop also brings it to the front. */
  const select = (uid: number) => {
    setSel(uid);
    patch(uid, { z: ++top.current });
  };
  const add = (p: number) => {
    if (placed.length >= MAX_STICKERS) return;
    const uid = next.current++;
    setPlaced([...placed, { uid, p, x: 500 + ((uid * 97) % 240) - 120, y: 500 + ((uid * 61) % 240) - 120, s: 1, r: 0, z: ++top.current }]);
    setSel(uid);
    play('sticker');
  };
  const remove = () => {
    setPlaced(placed.filter((p) => p.uid !== sel));
    setSel(null);
  };

  // Four things: order + editable title, plate, scrollable ingredient bar, Serve button.
  return (
    <section class="cc-phone cc-compose g-fill">
      <div class="cc-order-line cc-ask">
        <div class="cc-order-text">
          <span class="eyebrow">Order · {meal}</span>
          {editingTitle ? (
            <form
              class="cc-title-form"
              onSubmit={(e) => {
                e.preventDefault();
                setEditingTitle(false);
              }}
            >
              <input
                class="input cc-title-input"
                autoFocus
                value={title}
                placeholder="Title your dish"
                maxLength={TITLE_MAX}
                enterKeyHint="done"
                aria-label="Dish title"
                onInput={(e) => {
                  const v = (e.target as HTMLInputElement).value;
                  setTitle(v);
                  if (v.trim()) setTitleHint(false);
                }}
                onBlur={() => setEditingTitle(false)}
              />
              <button
                type="submit"
                class="btn btn-s cc-title-done"
                aria-label="Save dish title"
                onPointerDown={(e) => e.preventDefault()}
              >
                <Check size={18} strokeWidth={3} aria-hidden="true" />
              </button>
            </form>
          ) : (
            <button
              type="button"
              class={`cc-title-btn${title.trim() ? ' is-titled' : ''}${titleHint ? ' is-hint' : ''}`}
              onClick={() => setEditingTitle(true)}
              aria-label={title.trim() ? `Edit dish title: ${title.trim()}` : 'Title your dish'}
            >
              <span class="cc-title-text">{title.trim() || 'Title your dish'}</span>
              <Pencil size={16} strokeWidth={2.5} aria-hidden="true" />
            </button>
          )}
        </div>
        <Timer deadline={view.deadline} total={view.cookMs} />
      </div>

      <div class="cc-plate-slot">
        <div class="cc-stagebox">
          <div ref={plate} class="cc-plate cc-canvas" role="group" aria-label={`Plate for ${meal}`} onPointerDown={() => setSel(null)}>
            {placed.map((st) => (
              <DragSticker
                key={st.uid}
                st={st}
                pantry={view.pantry}
                assets={assets}
                selected={st.uid === sel}
                onSelect={() => select(st.uid)}
                onMove={(x, y) => patch(st.uid, { x, y })}
              />
            ))}
          </div>
          {picked && (
            <div class="cc-controls">
              <button type="button" class="cc-x" style={spot(controlSpots(picked).remove)} aria-label={`Remove ${view.pantry[picked.p]?.name ?? 'prop'}`} onClick={remove}>
                <X aria-hidden="true" strokeWidth={3.5} />
              </button>
              <Grip key={picked.uid} st={picked} plate={plate} onChange={(c) => patch(picked.uid, c)} />
            </div>
          )}
        </div>
      </div>

      {hand.length ? (
        <div class="cc-tray" role="group" aria-label="Your props, drawn by the others: tap one to add it">
          {hand.map((i) => {
            const name = view.pantry[i]?.name ?? 'Prop';
            return (
              <button key={i} type="button" class="cc-tray-item" disabled={placed.length >= MAX_STICKERS} onClick={() => add(i)} aria-label={`Add ${name}`} title={name}>
                <Art asset={view.pantry[i]?.asset} assets={assets} outline label="" />
                <span class="cc-tray-name">{name}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <p class="g-muted cc-empty-hand">The pantry is bare today—nothing to plate just yet.</p>
      )}

      <div class="cc-dock cc-dock-cook">
        {titleHint && !title.trim() && (
          <p class="cc-title-hint" role="alert">
            Tap “Title your dish” above to name it before serving!
          </p>
        )}
        <button type="button" class="btn btn-primary btn-block" disabled={!placed.length} data-must-see onClick={serve}>
          Serve it up
        </button>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ phone: waiting and ranking

function PhoneWait({ view, lobby, assets, title }: { view: CookView; lobby: Lobby; assets: AssetMap; title: string }) {
  return (
    <section class="cc-phone">
      <Bar view={view} />
      <p class="cc-wait-title">{title}</p>
      <DoneBy view={view} lobby={lobby} />
      {!lobby.screenConnected && <PantryWall pantry={view.pantry} assets={assets} class="cc-wall-phone" />}
    </section>
  );
}

/** Tap dishes in order: they get 1, 2, 3. Tap a ranked dish to take it off (the ones below move up). */
function PhoneRank({ view, send, assets }: { view: CookView; send(a: CookAction): void; assets: AssetMap }) {
  const you = view.you!;
  const need = you.need;
  const [picks, setPicks] = useState<number[]>([]);
  const toggle = (id: number) =>
    setPicks((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length < need ? [...p, id] : p));
  // A partial ranking still counts when time runs out.
  useDraft(picks, (r) => send({ type: 'draft', ranking: r }), { deadline: view.deadline });
  const full = picks.length === need;
  return (
    <section class="cc-phone cc-rank">
      <Ask
        eyebrow="Taste test"
        text={`Tap your top ${need === 1 ? 'dish' : need}, favourite first`}
        deadline={view.deadline}
        total={VOTE_MS}
      />
      <div class="cc-rank-grid" role="group" aria-label="Dishes">
        {view.dishes.map((d) => {
          const own = d.id === you.ownDish;
          const at = picks.indexOf(d.id);
          return (
            <button
              key={d.id}
              type="button"
              class={`cc-rank-tile${at >= 0 ? ' is-ranked' : ''}`}
              disabled={own || (at < 0 && full)}
              aria-pressed={at >= 0}
              aria-label={`${d.title}${own ? ' (yours)' : ''}${at >= 0 ? `, ${ORDINAL[at]}` : ''}`}
              onClick={() => toggle(d.id)}
            >
              <DishPlate dish={d} pantry={view.pantry} assets={assets} />
              <span class="cc-rank-title">{d.title}</span>
              {own && <span class="cc-rank-own">Yours</span>}
              {at >= 0 && <b class="cc-rank-badge">{at + 1}</b>}
            </button>
          );
        })}
      </div>
      <div class="cc-dock">
        <button type="button" class="btn btn-primary btn-block" disabled={!full} onClick={() => send({ type: 'rank', dishes: picks })}>
          {full ? 'Submit ranking' : `Pick ${need - picks.length} more`}
        </button>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ ceremony (Comic Chaos style stacked tally)

/** Server-clock reveal schedule for dishes ordered highest-points-first (0 = top, last = bottom). */
function useCeremonySchedule(view: CookView) {
  const r = view.reveal;
  const order = r?.order ?? [];
  const delays = ceremonyDelays(order.length);
  const now = useServerNow(100);
  const reduced = typeof window !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const startAt = r?.dishesStartAt ?? r?.startAt ?? now;
  const favsActive = !!r && r.favorites.length > 0 && view.phase === 'reveal' && !reduced && now < startAt;
  const isShown = (i: number) => view.phase === 'done' || reduced || now >= startAt + (delays[i] ?? 0);
  const shownCount = order.reduce((n, _, i) => n + (isShown(i) ? 1 : 0), 0);
  const allShown = order.length === 0 || isShown(0);
  return { order, isShown, shownCount, allShown, reduced, favsActive };
}

/** Voter punches: overlapping mini badges on TV card corner, or named chips on phone. */
function VoterPunches({ ids, lobby, screen }: { ids: readonly string[]; lobby: Lobby; screen: boolean }) {
  if (!ids.length) return null;
  const names = ids.map((id) => playerOf(lobby, id)?.name ?? 'Someone');
  if (screen) {
    const shown = ids.slice(0, ids.length > 5 ? 4 : 5);
    const more = ids.length - shown.length;
    return (
      <span class="cc-voter-row" role="img" aria-label={`Ranked by ${names.join(', ')}`}>
        {shown.map((id) => {
          const pl = playerOf(lobby, id);
          return <Avatar key={id} name={pl?.name ?? '?'} color={pl?.color ?? '#9aa5b1'} size={u(4.2)} />;
        })}
        {more > 0 && <span class="cc-voter-more">+{more}</span>}
      </span>
    );
  }
  return (
    <ul class="cc-voters" aria-label={`Ranked by ${names.join(', ')}`}>
      {ids.map((id) => {
        const pl = playerOf(lobby, id);
        return (
          <li key={id} class="cc-voter-chip">
            <Avatar name={pl?.name ?? '?'} color={pl?.color ?? '#9aa5b1'} size="24px" />
            <span>{pl?.name ?? 'Someone'}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Overlaid citation-style stamp showing bonus points earned by prop artists for how often this dish was ranked. */
function SideBonusStamp({ res, lobby, screen }: { res: DishResult; lobby: Lobby; screen: boolean }) {
  const placed = res.places.reduce((a, b) => a + b, 0);
  if (!placed || !res.artists.length) return null;
  const bonus = PROP_PTS * placed;
  const artistNames = res.artists.map((id) => playerOf(lobby, id)?.name ?? 'Someone').join(', ');
  return (
    <div class="cc-side-bonus" aria-label={`Side bonus +${bonus} to ${artistNames}`}>
      <span class="cc-side-stamp">+{bonus} SIDE BONUS</span>
      <span class="cc-side-artists">
        <Palette aria-hidden="true" />
        {res.artists.map((id) => {
          const pl = playerOf(lobby, id);
          return <Avatar key={id} name={pl?.name ?? 'Someone'} color={pl?.color ?? '#9aa5b1'} size={screen ? u(3.6) : '24px'} />;
        })}
      </span>
    </div>
  );
}

/** The small share button for one dish: a picture of the plate and its recipe card. Phones only. */
function DishKeepsake({ dish, lobby, pantry, assets }: { dish: DishView; lobby: Lobby; pantry: Pantry; assets: AssetMap }) {
  return (
    <KeepsakeButton
      class="cc-keep"
      label={`Share ${dish.title || 'this dish'}`}
      make={() => dishKeepsake({ dish, pantry, assets, cook: playerOf(lobby, dish.by)?.name ?? 'someone' })}
    />
  );
}

function DishCeremonyCard({
  dish,
  res,
  lobby,
  pantry,
  assets,
  screen,
}: {
  dish: DishView;
  res: DishResult;
  lobby: Lobby;
  pantry: Pantry;
  assets: AssetMap;
  screen: boolean;
}) {
  const voterIds = res.voters.map((v) => v.by);
  return (
    <article class="cc-dish-card">
      <DishPlate dish={dish} pantry={pantry} assets={assets} />
      <div class="cc-dish-info">
        <h2 class="cc-dish-title">{dish.title}</h2>
        <PlayerChip lobby={lobby} id={dish.by ?? ''} size={screen ? u(4.2) : '28px'} />
        {!voterIds.length && <p class="g-muted cc-no-votes">No votes</p>}
        {!screen && <DishKeepsake dish={dish} lobby={lobby} pantry={pantry} assets={assets} />}
      </div>
      <SideBonusStamp res={res} lobby={lobby} screen={screen} />
      {!screen && voterIds.length > 0 && <VoterPunches ids={voterIds} lobby={lobby} screen={false} />}
    </article>
  );
}

/** The player's own points, with where each came from. */
function MyPoints({ lines, size }: { lines: PointsLine[]; size?: 'm' | 'l' }) {
  if (!lines.length) return <p class="g-muted">No points on the menu this round—still looked delicious!</p>;
  return <PointsNote lines={lines} total={lines.length > 1 ? lines.reduce((a, l) => a + l.pts, 0) : undefined} size={size} />;
}

/** What players voted for your dish (shown on phone once that dish lands in the TV ceremony). */
function YourDishVotes({ view, lobby, assets }: { view: CookView; lobby: Lobby; assets: AssetMap }) {
  const { order, isShown, allShown } = useCeremonySchedule(view);
  const you = view.you!;
  const r = view.reveal;
  const ownId = you.ownDish;
  const ownOrderIdx = ownId >= 0 ? order.indexOf(ownId) : -1;
  const ownRevealed = allShown || (ownOrderIdx >= 0 && isShown(ownOrderIdx));
  const ownRes = r && ownId >= 0 ? r.detail[ownId] : null;
  const ownDish = ownId >= 0 ? view.dishes[ownId] : null;

  return (
    <div class="cc-phone-reveal">
      {allShown ? <MyPoints lines={you.points} /> : <LookUp lobby={lobby} words="Eyes up front" />}
      {ownDish && ownRes && ownRevealed && (
        <div class="cc-my-voters">
          <p class="eyebrow">Votes for “{ownDish.title}” · +{ownRes.pts}</p>
          {ownRes.voters.length ? (
            <VoterPunches ids={ownRes.voters.map((v) => v.by)} lobby={lobby} screen={false} />
          ) : (
            <p class="g-muted">No votes on your dish this time—a hidden gem!</p>
          )}
          <DishKeepsake dish={ownDish} lobby={lobby} pantry={view.pantry} assets={assets} />
        </div>
      )}
    </div>
  );
}

function FavoriteCard({
  fav,
  place,
  pantry,
  assets,
  lobby,
  screen,
}: {
  fav: FavoriteProp;
  place: number;
  pantry: Pantry;
  assets: AssetMap;
  lobby: Lobby;
  screen: boolean;
}) {
  const prop = pantry[fav.id];
  if (!prop) return null;
  return (
    <div class="cc-fav-item">
      <span class="cc-tape eyebrow">#{place} Crowd favourite</span>
      <div class="cc-card cc-fav-card" style={{ '--tilt': `${((prop.id * 37) % 5) - 2}deg` }}>
        <Art asset={prop.asset} assets={assets} label={prop.name} />
        <span class="cc-card-name">{prop.name}</span>
      </div>
      <div class="cc-fav-meta">
        {prop.by && <PlayerChip lobby={lobby} id={prop.by} size={screen ? u(4.2) : '28px'} />}
        <p class="cc-fav-uses">
          Used in {fav.dishes} {fav.dishes === 1 ? 'dish' : 'dishes'}
        </p>
      </div>
    </div>
  );
}

function RevealBoard({ view, assets, lobby, screen, closer }: { view: CookView; assets: AssetMap; lobby: Lobby; screen: boolean; closer?: ComponentChildren }) {
  const r = view.reveal!;
  const { order, isShown, shownCount, allShown, reduced, favsActive } = useCeremonySchedule(view);
  useSfxCue(shownCount, (n) => {
    if (!n || reduced) return;
    const idx = order.length - n;
    const id = order[idx];
    const pts = r.detail[id]?.pts ?? 0;
    if (pts > 0 && idx === 0) sfx.play('winner');
    else if (pts > 0 && idx === 1) sfx.play('award', { pitch: 2 });
    else if (pts > 0 && idx === 2) sfx.play('award', { pitch: 0 });
    else play('serve');
  });

  if (favsActive) {
    const items = r.favorites.map((fav, idx) => (
      <FavoriteCard key={fav.id} fav={fav} place={idx + 1} pantry={view.pantry} assets={assets} lobby={lobby} screen={screen} />
    ));
    return (
      <section class={screen ? 'cc-ceremony is-fill cc-fav-ceremony' : 'cc-ceremony cc-fav-ceremony'}>
        <p class="g-title">Most-used ingredients</p>
        <RevealStage class="cc-fav-stage" layout="single" startAt={r.startAt} interval={r.favoriteStepMs} items={items} />
      </section>
    );
  }

  const topPts = order.length ? (r.detail[order[0]]?.pts ?? 0) : 0;
  const visible = order.filter((_, i) => isShown(i));
  const list = (
    <ol class={screen ? 'cc-tally' : 'cc-tally is-phone'}>
      {visible.map((id) => {
        const dish = view.dishes[id];
        const res = r.detail[id];
        const isTop = topPts > 0 && res.pts === topPts;
        return (
          <li key={id} class={`cc-rank${isTop ? ' is-top' : ''} is-shown`}>
            <span class="cc-pts-badge" role="img" aria-label={`${res.pts} points`}>
              {res.pts > 0 ? `+${res.pts}` : '0'}
            </span>
            <DishCeremonyCard dish={dish} res={res} lobby={lobby} pantry={view.pantry} assets={assets} screen={screen} />
            {screen && <VoterPunches ids={res.voters.map((v) => v.by)} lobby={lobby} screen />}
          </li>
        );
      })}
    </ol>
  );

  return screen ? (
    <section class="cc-ceremony is-fill">
      <p class="g-title">And the royal tasting is in!</p>
      {list}
    </section>
  ) : (
    <section class="cc-ceremony">
      {list}
      {allShown && closer && <div class="cc-closer-inline">{closer}</div>}
    </section>
  );
}

// ------------------------------------------------------------------ top-level components

function Player({ view, send, lobby, assets: _shared }: PlayerProps<CookView, CookAction>) {
  useCookCues(view);
  const assets = useAssets(assetIds(view));
  const you = view.you;
  if (!you) return <LookUp lobby={lobby} words={lobby.screenConnected ? 'Watch the screen' : 'You play next'} />;

  if (view.phase === 'draw') {
    return you.submitted ? (
      <PhoneWait view={view} lobby={lobby} assets={assets} title="Tucked safely into the pantry!" />
    ) : (
      <DrawProp key={view.round} view={view} send={send} />
    );
  }
  if (view.phase === 'cook') {
    return you.submitted ? (
      <PhoneWait view={view} lobby={lobby} assets={assets} title="Compliments to the chef—dish served!" />
    ) : (
      <Compose view={view} send={send} assets={assets} />
    );
  }
  if (view.phase === 'vote') {
    return you.submitted ? (
      <PhoneWait view={view} lobby={lobby} assets={assets} title="Your rankings are in!" />
    ) : (
      <PhoneRank view={view} send={send} assets={assets} />
    );
  }

  // reveal / done
  return (
    <section class="cc-phone">
      {lobby.screenConnected ? (
        <YourDishVotes view={view} lobby={lobby} assets={assets} />
      ) : (
        <RevealBoard view={view} assets={assets} lobby={lobby} screen={false} closer={<MyPoints lines={you.points} />} />
      )}
    </section>
  );
}

function Screen({ view, lobby, assets: _shared }: ScreenProps<CookView>) {
  useCookCues(view);
  const assets = useAssets(assetIds(view));
  const few = view.active.length <= 8;

  if (view.phase === 'draw') {
    const none = view.pantry.length === 0;
    return (
      <section class="cc-screen">
        <header class="cc-head">
          <div>
            <p class="cc-tape eyebrow">{phaseLabel(view)}</p>
            <h1 class="g-title">{view.round === 1 ? 'Sketch your ingredient' : 'Sketch a scene prop'}</h1>
          </div>
          <Timer deadline={view.deadline} total={view.drawMs} size="l" />
        </header>
        {none ? (
          <div class="cc-done-stage">
            <DoneBy view={view} lobby={lobby} size={u(13)} named={few} />
          </div>
        ) : (
          <>
            <PantryWall pantry={view.pantry} assets={assets} class="cc-wall-screen" fill />
            <DoneBy view={view} lobby={lobby} size={u(6)} named={few} />
          </>
        )}
      </section>
    );
  }

  if (view.phase === 'cook') {
    return (
      <section class="cc-screen">
        <header class="cc-head">
          <h1 class="g-title">Plate your masterpiece</h1>
          <Timer deadline={view.deadline} total={view.cookMs} size="l" />
        </header>
        <PantryWall pantry={view.pantry} assets={assets} class="cc-wall-screen" fill />
        <DoneBy view={view} lobby={lobby} size={u(6)} named={few} />
      </section>
    );
  }

  if (view.phase === 'vote') {
    const need = Math.min(RANK_SLOTS, Math.max(1, view.dishes.length - 1));
    return (
      <section class="cc-screen">
        <header class="cc-head">
          <h1 class="g-title">Taste test on your phone!</h1>
          <Timer deadline={view.deadline} total={VOTE_MS} size="l" />
        </header>
        <div class="cc-vote-stage">
          <p class="cc-closer-text">Rank your top {need === 1 ? 'dish' : need} on your phone</p>
        </div>
        <DoneBy view={view} lobby={lobby} size={u(6)} named={few} />
      </section>
    );
  }

  return (
    <section class="cc-screen cc-screen-reveal">
      <RevealBoard view={view} assets={assets} lobby={lobby} screen />
    </section>
  );
}

function Rules() {
  return (
    <RulesSheet
      story="The banquet hall is packed with hungry royals, and King Mustard has just announced that the pantry is empty. (I have my suspicions about where it all went.) First, everyone stocks the shelves with their own drawings. Then you'll plate a mystery dish using whatever strange odds and ends your friends left behind!"
      how={[
        'Stock the pantry: draw an ingredient, then a scene prop, and give each one a name.',
        'Dinner service! You get a secret meal order and a handful of props drawn by other guests. Title your dish, arrange them on your plate, and serve it up.',
        'Everyone ranks their favourite dishes, best first. Naturally, you can’t vote for your own.',
      ]}
      scoring={[
        'Chefs score when their dish ranks high.',
        'Artists score when their props appear on a dish that ranks well.',
      ]}
      note="Anything still on your board when the kitchen bell rings is served as-is—never a wasted dish!"
    />
  );
}

export default { Player: hostPlayer(Player, useHost), Screen: hostScreen(Screen, useHost), Rules } satisfies ClientGameModule;
