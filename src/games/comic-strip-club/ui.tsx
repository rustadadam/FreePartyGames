// Comic Strip Club UI. Phone: write a premise, draw a panel, watch, vote. Screen: big 3-up strips.
// With no screen connected the phones play the reveal themselves (single panel at a time).
import { useRef, useState } from 'preact/hooks';
import {
  DrawingCanvas,
  PlayerChip,
  PointsNote,
  RevealStage,
  RulesSheet,
  StrokeView,
  Timer,
  Vote,
  playerOf,
  sfx,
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
import { rankStrips, type CscAction, type CscView, type Panel, type Remix, type StripView } from './logic';
import { MAX_PROMPT_CHARS, PANEL_ASPECT, PANELS } from './constants';
import { PREMISES } from './content';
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
  if (asset === null) return <div class="cs-panel cs-blank">Blank panel</div>;
  const drawing = assets[asset] as Drawing | undefined;
  return (
    <div class="cs-panel">
      {drawing ? <StrokeView drawing={drawing} aspect={PANEL_ASPECT} animate={animate ? 900 : undefined} label={label ?? 'Comic panel'} /> : <div class="cs-ghost" />}
    </div>
  );
}

function Caption({ children, auto }: { children: string; auto?: boolean }) {
  return (
    <p class="cs-caption">
      <span class="cs-cap-text">
        {children}
        {auto && <span class="cs-auto"> (random premise)</span>}
      </span>
    </p>
  );
}

function ArtistRow({ panels, lobby }: { panels: Panel[]; lobby: Lobby }) {
  return (
    <p class="cs-credits">
      {panels.map((p, i) => (
        <span key={i}>
          {playerOf(lobby, p.by)?.name ?? 'Someone'}
          {p.asset === null ? ' (blank)' : ''}
          {i < panels.length - 1 ? ' · ' : ''}
        </span>
      ))}
    </p>
  );
}

/** A finished strip, all panels shown (vote options, tally). `compact` is the thumbnail used on the TV grids. */
function Strip({ strip, assets, lobby, compact, credits = true }: { strip: StripView | Remix; assets: AssetMap; lobby: Lobby; compact?: boolean; credits?: boolean }) {
  const caption = 'prompt' in strip ? strip.prompt : strip.title;
  return (
    <figure class={`cs-strip${compact ? ' is-compact' : ''}`}>
      <Caption auto={'auto' in strip && strip.auto}>{caption}</Caption>
      <div class="cs-row">
        {strip.panels.map((p, i) => (
          <PanelBox key={i} asset={p.asset} assets={assets} />
        ))}
      </div>
      {credits && <ArtistRow panels={strip.panels} lobby={lobby} />}
    </figure>
  );
}

/** Vote-wall columns: big for a small room, denser as strips pile up so 20 fit one TV screen. */
export function wallColumns(n: number): number {
  return n <= 2 ? 2 : n <= 6 ? 3 : n <= 12 ? 4 : n <= 20 ? 5 : 6;
}

/** Which strip of a server-clock timeline is on right now. */
function useStripClock(startAt: number, stripMs: number, count: number) {
  const now = useServerNow(200);
  const t = now - startAt;
  if (t < 0) return { idx: -1, start: startAt, wait: -t };
  const idx = Math.min(count - 1, Math.floor(t / stripMs));
  return { idx, start: startAt + idx * stripMs, wait: 0 };
}

function Progress({ view, lobby }: { view: CscView; lobby: Lobby }) {
  const waiting = view.players.filter((p) => !view.done.includes(p) && !view.gone.includes(p));
  return (
    <div class="cs-progress">
      <p class="eyebrow">
        {view.players.length - waiting.length - view.gone.length} of {view.players.length - view.gone.length} done
      </p>
      <div class="g-row cs-waiting">
        {waiting.map((id) => (
          <PlayerChip key={id} lobby={lobby} id={id} />
        ))}
      </div>
    </div>
  );
}

// ---------- reveal ----------

/** One strip being revealed: caption first, then a panel every stepMs. */
function RevealPhone({ view, assets, lobby }: { view: CscView; assets: AssetMap; lobby: Lobby }) {
  const strips = view.strips!;
  const r = view.reveal!;
  const { idx, start } = useStripClock(r.startAt, r.stripMs, strips.length);
  useSfxCue(idx, () => sfx.play('card'));
  if (idx < 0) return <p class="g-call cs-call">Strips start soon…</p>;
  const strip = strips[idx];
  return (
    <section class="g-stack">
      <p class="eyebrow">
        Strip {idx + 1} of {strips.length}
      </p>
      <RevealStage
        key={idx}
        layout="single"
        startAt={start}
        interval={r.stepMs}
        sound={(i) => i > 0 && flip()}
        items={[
          <Caption key="c" auto={strip.auto}>
            {strip.prompt}
          </Caption>,
          ...strip.panels.map((p, i) => <PanelBox key={i} asset={p.asset} assets={assets} animate />),
        ]}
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
      <p class="eyebrow">
        Strip {idx + 1} of {strips.length}
      </p>
      <Caption auto={strip.auto}>{strip.prompt}</Caption>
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
  if (idx < 0) return <div class="g-center"><p class="g-call cs-call">Bonus round: remixed strips</p></div>;
  const strip = remix[idx];
  const step = view.stepMs;
  return (
    <section class={screen ? 'cs-stage' : 'g-stack'}>
      <p class="eyebrow">
        Bonus remix {idx + 1} of {remix.length}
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

/** Every strip, ranked, with its votes. The TV shows a grid that fits one screen; a phone with no TV scrolls the list. */
function Tally({ view, assets, lobby, screen }: { view: CscView; assets: AssetMap; lobby: Lobby; screen: boolean }) {
  const ranked = rankStrips(view.strips ?? [], view.counts);
  const n = ranked.length;
  // Same columns as the vote wall (Results.columnsFor is tuned for one-line list rows: too few columns for 4:3 strips).
  const cols = screen ? Math.max(1, Math.min(n, wallColumns(n))) : 1;
  return (
    <section class={screen ? `cs-stage${n > 12 ? ' is-dense' : ''}` : 'g-stack'}>
      <p class="g-title">The votes are in</p>
      <ol class={screen ? 'cs-tally' : 'cs-tally is-phone'} data-cols={cols} style={{ '--cols': String(cols), '--rows': String(Math.ceil(n / cols)) } as Record<string, string>}>
        {ranked.map(({ strip, votes, place }) => (
          <li key={strip.id} class={`cs-rank${place === 1 && votes > 0 ? ' is-top' : ''}`}>
            <span class="cs-place" aria-label={`Place ${place}`}>
              {place}
            </span>
            <span class="cs-votes" aria-label={`${votes} votes`}>
              {votes}
            </span>
            <Strip strip={strip} assets={assets} lobby={lobby} compact={screen} credits={!screen || n <= 6} />
          </li>
        ))}
      </ol>
    </section>
  );
}

// ---------- phone steps ----------

function PromptStep({ view, send }: { view: CscView; send(a: CscAction): void }) {
  const [text, setText] = useState('');
  const sent = !!view.you?.submitted;
  const clean = text.trim();
  useDraft(text, (t) => send({ type: 'draft', text: t.trim() }), { deadline: view.deadline, enabled: !sent });
  return (
    <>
      <section class="g-stack cs-body">
        <div class="g-spread">
          <span class="eyebrow">Write a comic idea</span>
          <Timer deadline={view.deadline} total={view.promptMs} />
        </div>
        <textarea
          class="input cs-text"
          rows={4}
          maxLength={MAX_PROMPT_CHARS}
          placeholder="A snail opens a delivery company…"
          aria-label="Comic idea"
          value={text}
          disabled={sent}
          onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
        />
        <button type="button" class="btn btn-s cs-random" disabled={sent} onClick={() => setText(PREMISES[Math.floor(Math.random() * PREMISES.length)])}>
          Give me an idea
        </button>
      </section>
      <div class="cs-dock">
        {sent ? (
          <p class="cs-wait">Sent. Waiting for the others.</p>
        ) : (
          <button type="button" class="btn btn-primary btn-block" disabled={!clean} onClick={() => send({ type: 'prompt', text: clean })}>
            Send idea
          </button>
        )}
      </div>
    </>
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
    <>
      <section class="g-stack cs-body">
        <div class="g-spread">
          <span class="eyebrow">{src?.kind === 'prompt' ? `Draw panel 1 of ${PANELS}` : `Draw what happens next (${view.round} of ${PANELS})`}</span>
          <Timer deadline={view.deadline} total={view.drawMs} onExpire={submit} />
        </div>
        {src?.kind === 'prompt' ? <Caption>{src.text}</Caption> : <PanelBox asset={src?.kind === 'panel' ? src.asset : null} assets={assets} />}
        <div class={`cs-paper${sent ? ' is-sent' : ''}`}>
          <DrawingCanvas aspect={PANEL_ASPECT} strokes={strokes} onChange={setStrokes} colors={INKS} disabled={sent} label={`Panel ${view.round}`} />
        </div>
      </section>
      <div class="cs-dock">
        {sent ? (
          <>
            <p class="cs-wait">Sent. Waiting for the others.</p>
            {!lobby.screenConnected && <Progress view={view} lobby={lobby} />}
          </>
        ) : (
          <button type="button" class="btn btn-primary btn-block" onClick={submit}>
            {strokes.length ? 'Send panel' : 'Leave it blank'}
          </button>
        )}
      </div>
    </>
  );
}

function VoteStep({ view, send, assets, me }: { view: CscView; send(a: CscAction): void; assets: AssetMap; me: string }) {
  const options = (view.strips ?? []).map((s) => ({
    id: s.id,
    label: s.prompt,
    disabled: s.id === me,
    hint: s.id === me ? 'Your premise. You can’t vote for it.' : undefined,
    media: (
      <div class="cs-mini">
        {s.panels.map((p, i) => (
          <PanelBox key={i} asset={p.asset} assets={assets} />
        ))}
      </div>
    ),
  }));
  return (
    <section class="g-stack cs-body">
      <div class="g-spread">
        <span class="eyebrow">Pick your favourite strip</span>
        <Timer deadline={view.deadline} total={40_000} />
      </div>
      <Vote options={options} value={view.you?.vote} onVote={(id) => send({ type: 'vote', strip: id })} label="Favourite strip" />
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
        return <PromptStep view={view} send={send} />;
      case 'draw':
        return <DrawStep key={view.round} view={view} send={send} assets={assets} lobby={lobby} />;
      case 'reveal':
        return (
          <section class="cs-body">
            {screenOn ? <p class="g-call cs-call">Look at the screen.</p> : <RevealPhone view={view} assets={assets} lobby={lobby} />}
          </section>
        );
      case 'vote':
        return <VoteStep view={view} send={send} assets={assets} me={me} />;
      case 'tally':
        return (
          <section class="cs-body g-stack">
            {screenOn ? <p class="g-call cs-call">Look at the screen.</p> : <Tally view={view} assets={assets} lobby={lobby} screen={false} />}
          </section>
        );
      default:
        return (
          <section class="cs-body">
            {screenOn ? <p class="g-call cs-call">Remixed strips are on the screen.</p> : <RemixView view={view} assets={assets} lobby={lobby} screen={false} />}
          </section>
        );
    }
  })();
  // Where this player's points came from: theirs only, from the tally on.
  const earned = view.you?.earned ?? [];
  return (
    <div class="cs-root">
      {body}
      {earned.length > 0 && (
        <div class="cs-dock">
          <PointsNote lines={earned} total={earned.length > 1 ? earned.reduce((t, l) => t + l.pts, 0) : undefined} />
        </div>
      )}
    </div>
  );
}

// ---------- Screen ----------

function Screen({ view, assets: _a, lobby }: ScreenProps<CscView>) {
  useComicCues(view);
  const assets = useAssets(assetIds(view));
  switch (view.phase) {
    case 'prompt':
    case 'draw':
      return (
        <section class="cs-stage cs-center">
          <p class="eyebrow">{view.phase === 'prompt' ? 'Ideas' : `Panel ${view.round} of 3`}</p>
          <p class="g-title">{view.phase === 'prompt' ? 'Write a comic idea on your phone' : 'Draw your panel on your phone'}</p>
          <Timer deadline={view.deadline} total={view.phase === 'prompt' ? view.promptMs : view.drawMs} size="l" />
          <Progress view={view} lobby={lobby} />
        </section>
      );
    case 'reveal':
      return <RevealScreen view={view} assets={assets} lobby={lobby} />;
    case 'vote': {
      const strips = view.strips ?? [];
      const dense = strips.length > 12;
      const cols = wallColumns(strips.length);
      return (
        <section class={`cs-stage${dense ? ' is-dense' : ''}`}>
          <div class="g-spread cs-vote-head">
            <p class="g-title">Vote for your favourite strip</p>
            <div class="cs-vote-meta">
              <p class="g-muted cs-voted">
                {view.voted.length} of {view.players.length - view.gone.length} voted
              </p>
              <Timer deadline={view.deadline} total={40_000} size="m" />
            </div>
          </div>
          <div class="cs-wall" data-cols={cols} style={{ '--cols': String(cols) } as Record<string, string>}>
            {strips.map((s) => (
              <Strip key={s.id} strip={s} assets={assets} lobby={lobby} compact credits={strips.length <= 6} />
            ))}
          </div>
        </section>
      );
    }
    case 'tally':
      return (
        <Tally view={view} assets={assets} lobby={lobby} screen />
      );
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
