// Comic Strip Club UI. Phone: write a premise, draw a panel, watch, vote. Screen: big 3-up strips.
// With no screen connected the phones play the reveal themselves (single panel at a time).
import { useEffect, useRef, useState } from 'preact/hooks';
import { ArrowRight, Check, Dices, ImageOff, Pencil } from 'lucide-preact';
import {
  DoneWall,
  DrawingCanvas,
  LookUp,
  PointsNote,
  RevealStage,
  RoundDots,
  RulesSheet,
  StrokeView,
  Timer,
  Vote,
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
import type { ClientGameModule, PlayerProps, ScreenProps, AssetMap } from '../../client/gameModule';
import type { Lobby } from '../../shared/types';
import { rankStrips, type CscAction, type CscView, type Panel, type Remix, type Source, type StripView } from './logic';
import { MAX_PROMPT_CHARS, PANEL_ASPECT, PANELS } from './constants';
import { PREMISES } from './content';
import { fitWall, type WallFit } from './layout';
import { play } from './sfx';
import './ui.css';

const INKS = ['#14101f', '#e5484d', '#ff8a1f', '#f2c200', '#3fbf6f', '#1d8fe0', '#7a5cff', '#8b5a2b'];

// ---------- shared bits ----------

/** Sound (room audio device only): a tick per premise, panel and vote in; a rimshot for the tally. */
function useComicCues(view: CscView) {
  useSfxCount(view.done.length);
  useSfxCount(view.voted.length);
  useSfxCue(view.phase, (p) => p === 'tally' && play('rimshot'));
}

const flip = () => play('flip');

function assetIds(view: CscView): string[] {
  const ids: string[] = [];
  const add = (p: Panel) => p.asset && ids.push(p.asset);
  view.strips?.forEach((s) => s.panels.forEach(add));
  view.remix?.forEach((r) => r.panels.forEach(add));
  if (view.you?.source?.kind === 'panel' && view.you.source.asset) ids.push(view.you.source.asset);
  return ids;
}

function PanelBox({ asset, assets, label, animate }: { asset: string | null; assets: AssetMap; label?: string; animate?: boolean }) {
  if (asset === null)
    return (
      <div class="cs-panel cs-blank" role="img" aria-label="Blank panel">
        <ImageOff aria-hidden="true" />
      </div>
    );
  const drawing = assets[asset] as Drawing | undefined;
  return (
    <div class="cs-panel">
      {drawing ? <StrokeView drawing={drawing} aspect={PANEL_ASPECT} animate={animate ? 900 : undefined} label={label ?? 'Comic panel'} /> : <div class="cs-ghost" />}
    </div>
  );
}

function Caption({ children }: { children: string }) {
  return (
    <p class="cs-caption">
      <span class="cs-cap-text">{children}</span>
    </p>
  );
}

/** A finished strip, all panels shown (phone vote options, tally). `compact` is the thumbnail used on the TV grids. */
function Strip({ strip, assets, compact }: { strip: StripView | Remix; assets: AssetMap; compact?: boolean }) {
  const caption = 'prompt' in strip ? strip.prompt : strip.title;
  return (
    <figure class={`cs-strip${compact ? ' is-compact' : ''}`}>
      <Caption>{caption}</Caption>
      <div class="cs-row">
        {strip.panels.map((p, i) => (
          <PanelBox key={i} asset={p.asset} assets={assets} />
        ))}
      </div>
    </figure>
  );
}

// ---------- TV grid sizing (the maths is in layout.ts) ----------

/** Available TV wall width and extra vertical room beyond 16:9, both in --u. */
function useWallBox(): { w: number; extra: number } {
  const measure = () => {
    if (typeof window === 'undefined') return { w: 158, extra: 0 };
    const { innerWidth: vw, innerHeight: vh } = window;
    const uPx = vw / vh <= 1.2 ? Math.min(vh / 100, vw * 0.0085) : Math.min(vh / 100, vw * 0.0075);
    if (uPx <= 0) return { w: 158, extra: 0 };
    return {
      w: Math.min(158, Math.max(60, Math.floor((vw * 0.9) / uPx))),
      extra: Math.min(60, Math.max(0, Math.floor(vh / uPx - 100))),
    };
  };
  const [box, setBox] = useState(measure);
  useEffect(() => {
    const on = () => setBox(measure());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return box;
}

const longest = (strips: readonly StripView[]) => strips.reduce((m, s) => Math.max(m, s.prompt.length), 20);
const longestWord = (strips: readonly StripView[]) =>
  strips.reduce((m, s) => s.prompt.split(/\s+/).reduce((n, w) => Math.max(n, w.length), m), 4);

/** CSS variables a TV grid reads (see ui.css). */
function wallVars(fit: WallFit): Record<string, string> {
  return {
    '--cols': String(fit.cols),
    '--cw': `${fit.cw}`,
    '--cap': `calc(${fit.cap} * var(--u))`,
    '--badge': `calc(${fit.badge} * var(--u))`,
    '--lines': fit.clamp ? String(fit.clamp) : 'none',
  };
}

/** Which strip of a server-clock timeline is on right now. */
function useStripClock(startAt: number, stripMs: number, count: number) {
  const now = useServerNow(200);
  const t = now - startAt;
  if (t < 0) return { idx: -1, start: startAt, wait: -t };
  const idx = Math.min(count - 1, Math.floor(t / stripMs));
  return { idx, start: startAt + idx * stripMs, wait: 0 };
}

/** Who still has to act: one punch each, lit with a check once done. */
function Done({ view, lobby, size }: { view: CscView; lobby: Lobby; size: string }) {
  const ids = view.players.filter((p) => !view.gone.includes(p));
  return <DoneWall lobby={lobby} ids={ids} done={view.done} size={size} named={ids.length <= 8} />;
}


/** Sent: one big check, no words. */
function DoneMark() {
  return (
    <span class="cs-sent" role="img" aria-label="Sent">
      <Check strokeWidth={3.5} aria-hidden="true" />
    </span>
  );
}

// ---------- reveal ----------

/** One strip being revealed: caption first, then a panel every stepMs. */
function RevealPhone({ view, assets, lobby }: { view: CscView; assets: AssetMap; lobby: Lobby }) {
  const strips = view.strips!;
  const r = view.reveal!;
  const { idx, start } = useStripClock(r.startAt, r.stripMs, strips.length);
  useSfxCue(idx, () => sfx.play('card'));
  if (idx < 0) return <LookUp lobby={lobby} words="Strips start soon" />;
  const strip = strips[idx];
  return (
    <section class="g-stack">
      <p class="cs-dots">
        <RoundDots round={idx + 1} rounds={strips.length} noun="Strip" />
      </p>
      <RevealStage
        key={idx}
        layout="single"
        startAt={start}
        interval={r.stepMs}
        sound={(i) => i > 0 && flip()}
        items={[<Caption key="c">{strip.prompt}</Caption>, ...strip.panels.map((p, i) => <PanelBox key={i} asset={p.asset} assets={assets} animate />)]}
      />
    </section>
  );
}

function RevealScreen({ view, assets, lobby }: { view: CscView; assets: AssetMap; lobby: Lobby }) {
  const strips = view.strips!;
  const r = view.reveal!;
  const { idx, start } = useStripClock(r.startAt, r.stripMs, strips.length);
  useSfxCue(idx, () => sfx.play('card'));
  if (idx < 0) return <div class="g-center"><p class="g-call cs-call">Strips start soon…</p></div>;
  const strip = strips[idx];
  return (
    <section class="cs-stage">
      <p class="cs-dots">
        <RoundDots round={idx + 1} rounds={strips.length} noun="Strip" size={u(2.2)} />
      </p>
      <Caption>{strip.prompt}</Caption>
      <div class="cs-board" key={idx}>
        <div class="cs-ghosts" aria-hidden="true">
          <span /> <span /> <span />
        </div>
        <RevealStage
          class="cs-overlay"
          layout="row"
          startAt={start + r.stepMs}
          interval={r.stepMs}
          sound={flip}
          items={strip.panels.map((p, i) => (
            <div key={i} class="cs-pane">
              <PanelBox asset={p.asset} assets={assets} animate />
              <span class="cs-by">{playerOf(lobby, p.by)?.name}</span>
            </div>
          ))}
        />
      </div>
    </section>
  );
}

function RemixView({ view, assets, lobby, screen }: { view: CscView; assets: AssetMap; lobby: Lobby; screen: boolean }) {
  const remix = view.remix ?? [];
  const { idx, start } = useStripClock(view.remixAt ?? 0, view.remixStripMs, remix.length || 1);
  if (!remix.length) return null;
  if (idx < 0) return screen ? <div class="g-center"><p class="g-call cs-call">Bonus remix</p></div> : <LookUp lobby={lobby} words="Bonus remix" />;
  const strip = remix[idx];
  const step = view.stepMs;
  return (
    <section class={screen ? 'cs-stage' : 'g-stack'}>
      <p class="cs-dots">
        <RoundDots round={idx + 1} rounds={remix.length} noun="Remix" size={screen ? u(2.2) : undefined} />
      </p>
      <Caption>{strip.title}</Caption>
      <div class={screen ? 'cs-board' : ''} key={idx}>
        {screen && (
          <div class="cs-ghosts" aria-hidden="true">
            <span /> <span /> <span />
          </div>
        )}
        <RevealStage
          class={screen ? 'cs-overlay' : undefined}
          layout={screen ? 'row' : 'single'}
          startAt={start}
          interval={step}
          sound={flip}
          items={strip.panels.map((p, i) => (
            <div key={i} class="cs-pane">
              <PanelBox asset={p.asset} assets={assets} animate />
              <span class="cs-by">{playerOf(lobby, p.by)?.name}</span>
            </div>
          ))}
        />
      </div>
    </section>
  );
}

/** Every strip with its votes. The TV shows a grid that fills the screen; a phone with no TV scrolls the list. */
function Tally({ view, assets, screen }: { view: CscView; assets: AssetMap; screen: boolean }) {
  const ranked = rankStrips(view.strips ?? [], view.counts);
  const box = useWallBox();
  const fit = screen ? fitWall(ranked.length, longest(view.strips ?? []), 72 + box.extra, true, longestWord(view.strips ?? []), box.w) : null;
  const list = (
    <ol class={screen ? 'cs-tally' : 'cs-tally is-phone'} style={fit ? (wallVars(fit) as Record<string, string>) : undefined}>
      {ranked.map(({ strip, votes, place }) => (
        <li key={strip.id} class={`cs-rank${place === 1 && votes > 0 ? ' is-top' : ''}`}>
          <span class="cs-votes" role="img" aria-label={`${votes} ${votes === 1 ? 'vote' : 'votes'}`}>
            {votes}
          </span>
          <Strip strip={strip} assets={assets} compact={screen} />
        </li>
      ))}
    </ol>
  );
  return screen ? (
    <section class="cs-stage is-fill">
      <p class="g-title">The votes are in</p>
      {list}
    </section>
  ) : (
    <section class="g-stack">{list}</section>
  );
}

// ---------- phone steps ----------

function PromptStep({ view, send, lobby }: { view: CscView; send(a: CscAction): void; lobby: Lobby }) {
  const [text, setText] = useState('');
  const sent = !!view.you?.submitted;
  const clean = text.trim();
  useDraft(text, (t) => send({ type: 'draft', text: t.trim() }), { deadline: view.deadline, enabled: !sent });
  return (
    <section class="cs-page cs-prompt">
      <div class="cs-head">
        <span class="eyebrow">Write a comic idea</span>
        <Timer deadline={view.deadline} total={view.promptMs} />
      </div>
      <div class="cs-field">
        <textarea
          class="input cs-text"
          maxLength={MAX_PROMPT_CHARS}
          placeholder="A snail opens a delivery company…"
          aria-label="Comic idea"
          value={text}
          disabled={sent}
          onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
        />
        {!sent && (
          <button type="button" class="cs-dice" aria-label="Give me an idea" onClick={() => setText(PREMISES[Math.floor(Math.random() * PREMISES.length)])}>
            <Dices aria-hidden="true" />
          </button>
        )}
      </div>
      <div class="cs-dock">
        {sent ? (
          <>
            <DoneMark />
            {!lobby.screenConnected && <Done view={view} lobby={lobby} size="32px" />}
          </>
        ) : (
          <button type="button" class="btn btn-primary btn-block" disabled={!clean} onClick={() => send({ type: 'prompt', text: clean })}>
            Send idea
          </button>
        )}
      </div>
    </section>
  );
}

/** What to draw from: the premise as one line, or the previous panel as a thumbnail. Tap to open it. */
function Brief({ src, assets }: { src: Source | null; assets: AssetMap }) {
  const [open, setOpen] = useState(false);
  if (!src) return null;
  const toggle = () => setOpen(!open);
  if (src.kind === 'prompt')
    return (
      <button type="button" class={`cs-brief${open ? ' is-open' : ''}`} aria-expanded={open} onClick={toggle}>
        {src.text}
      </button>
    );
  return (
    <button type="button" class={`cs-brief cs-brief-panel${open ? ' is-open' : ''}`} aria-expanded={open} aria-label="Previous panel" onClick={toggle}>
      <PanelBox asset={src.asset} assets={assets} />
      <ArrowRight aria-hidden="true" />
    </button>
  );
}

function DrawStep({ view, send, assets, lobby }: { view: CscView; send(a: CscAction): void; assets: AssetMap; lobby: Lobby }) {
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const sentRef = useRef(false);
  const latest = useRef(strokes);
  latest.current = strokes;
  const you = view.you!;
  const submit = () => {
    if (sentRef.current || you.submitted) return;
    sentRef.current = true;
    send({ type: 'panel', panel: view.round, strokes: latest.current });
  };
  const sent = you.submitted || sentRef.current;
  useDraft(strokes, (st) => send({ type: 'draft', panel: view.round, strokes: st }), { deadline: view.deadline, enabled: !sent });
  const src = you.source;
  return (
    <section class={`cs-page cs-draw${sent ? ' is-sent' : ''}`}>
      <div class="cs-head">
        <span class="eyebrow">{src?.kind === 'prompt' ? 'Draw the idea' : 'What happens next?'}</span>
        <RoundDots round={view.round} rounds={PANELS} noun="Panel" />
        <Timer deadline={view.deadline} total={view.drawMs} onExpire={submit} />
      </div>
      <Brief src={src} assets={assets} />
      <div class="cs-paper">
        <DrawingCanvas aspect={PANEL_ASPECT} strokes={strokes} onChange={setStrokes} colors={INKS} disabled={sent} tools={!sent} label={`Panel ${view.round}`} />
      </div>
      <div class="cs-dock">
        {sent ? (
          <>
            <DoneMark />
            {!lobby.screenConnected && <Done view={view} lobby={lobby} size="32px" />}
          </>
        ) : (
          <button type="button" class="btn btn-primary btn-block" onClick={submit}>
            {strokes.length ? 'Send panel' : 'Leave it blank'}
          </button>
        )}
      </div>
    </section>
  );
}

function VoteStep({ view, send, assets, me, lobby }: { view: CscView; send(a: CscAction): void; assets: AssetMap; me: string; lobby: Lobby }) {
  const tv = lobby.screenConnected;
  const options = (view.strips ?? []).map((s) => {
    const own = s.id === me;
    return {
      id: s.id,
      label: (
        <span class="cs-opt">
          <span class="cs-opt-text">{s.prompt}</span>
          {own && <Pencil class="cs-opt-icon" role="img" aria-label="Yours" />}
          {view.you?.vote === s.id && <Check class="cs-opt-check" strokeWidth={3.5} aria-hidden="true" />}
        </span>
      ),
      disabled: own,
      // No TV: the phone has to show the strips. With one, the TV does.
      media: tv ? undefined : (
        <div class="cs-mini">
          {s.panels.map((p, i) => (
            <PanelBox key={i} asset={p.asset} assets={assets} />
          ))}
        </div>
      ),
    };
  });
  return (
    <section class="cs-page">
      <div class="cs-head">
        <span class="eyebrow">Pick your favourite strip</span>
        <Timer deadline={view.deadline} total={40_000} />
      </div>
      <div class={`cs-vote${tv ? ' is-tv' : ''}`}>
        <Vote options={options} value={view.you?.vote} onVote={(id) => send({ type: 'vote', strip: id })} label="Favourite strip" />
      </div>
    </section>
  );
}

// ---------- Player ----------

function Player({ view, send, me, assets: _a, lobby }: PlayerProps<CscView, CscAction>) {
  useComicCues(view);
  const assets = useAssets(assetIds(view));
  const screenOn = lobby.screenConnected;
  const body = (() => {
    switch (view.phase) {
      case 'prompt':
        return <PromptStep view={view} send={send} lobby={lobby} />;
      case 'draw':
        return <DrawStep key={view.round} view={view} send={send} assets={assets} lobby={lobby} />;
      case 'reveal':
        return <section class="cs-body">{screenOn ? <LookUp lobby={lobby} words="Watch the strips" /> : <RevealPhone view={view} assets={assets} lobby={lobby} />}</section>;
      case 'vote':
        return <VoteStep view={view} send={send} assets={assets} me={me} lobby={lobby} />;
      case 'tally':
        return <section class="cs-body">{screenOn ? <LookUp lobby={lobby} words="The votes are in" /> : <Tally view={view} assets={assets} screen={false} />}</section>;
      default:
        return <section class="cs-body">{screenOn ? <LookUp lobby={lobby} words="Bonus remix" /> : <RemixView view={view} assets={assets} lobby={lobby} screen={false} />}</section>;
    }
  })();
  // Where this player's points came from: theirs only, on the tally page only.
  const earned = view.phase === 'tally' ? (view.you?.earned ?? []) : [];
  return (
    <div class="cs-root g-fill">
      {body}
      {earned.length > 0 && (
        <div class="cs-dock cs-points">
          <PointsNote lines={earned} total={earned.length > 1 ? earned.reduce((t, l) => t + l.pts, 0) : undefined} />
        </div>
      )}
    </div>
  );
}

// ---------- Screen ----------

function Screen({ view, assets: _a, lobby }: ScreenProps<CscView>) {
  useComicCues(view);
  const box = useWallBox();
  const assets = useAssets(assetIds(view));
  switch (view.phase) {
    case 'prompt':
    case 'draw': {
      const active = view.players.length - view.gone.length;
      return (
        <section class="cs-stage cs-center">
          {view.phase === 'draw' && <RoundDots round={view.round} rounds={PANELS} noun="Panel" size={u(2.4)} />}
          <p class="g-title">{view.phase === 'prompt' ? 'Write a comic idea on your phone' : 'Draw your panel on your phone'}</p>
          <Timer deadline={view.deadline} total={view.phase === 'prompt' ? view.promptMs : view.drawMs} size="m" />
          <Done view={view} lobby={lobby} size={u(active > 12 ? 5.5 : 8)} />
        </section>
      );
    }
    case 'reveal':
      return <RevealScreen view={view} assets={assets} lobby={lobby} />;
    case 'vote': {
      const strips = view.strips ?? [];
      const fit = fitWall(strips.length, longest(strips), 68 + box.extra, false, longestWord(strips), box.w);
      const ids = view.players.filter((p) => !view.gone.includes(p));
      return (
        <section class="cs-stage is-fill">
          <div class="g-spread cs-vote-head">
            <p class="g-title">Vote for your favourite strip</p>
            <div class="cs-vote-meta">
              <DoneWall lobby={lobby} ids={ids} done={view.voted} size={u(ids.length > 20 ? 2.8 : ids.length > 12 ? 3.6 : 5)} />
              <Timer deadline={view.deadline} total={40_000} size="m" />
            </div>
          </div>
          <div class="cs-wall" style={wallVars(fit) as Record<string, string>}>
            {strips.map((s) => (
              <Strip key={s.id} strip={s} assets={assets} compact />
            ))}
          </div>
        </section>
      );
    }
    case 'tally':
      return <Tally view={view} assets={assets} screen />;
    default:
      return <RemixView view={view} assets={assets} lobby={lobby} screen />;
  }
}

function Rules() {
  return (
    <RulesSheet
      story="The Comic Strip Club is open late, and every strip on tonight's bill starts with one idea from one of you. Nobody gets to finish their own. Pass it on, and see what it turns into."
      how={[
        'Everyone writes the idea for a comic. This is the premise.',
        `You get someone else's premise and draw the first panel. After that you only see the panel before yours, and draw the next one. Every strip has ${PANELS} panels.`,
        'Watch every strip play out, then vote for your favourite. You cannot vote for your own premise.',
        'After the votes, the club shuffles panels from different strips into remixed strips, just for fun.',
      ]}
      scoring={['Everyone who worked on a strip scores for each vote it gets']}
    />
  );
}

export default { Player, Screen, Rules } satisfies ClientGameModule;
