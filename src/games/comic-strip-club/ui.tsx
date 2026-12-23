// Comic Strip Club UI. Phone: write a premise, draw a panel, watch, vote. Screen: big 3-up strips.
// With no screen connected the phones play the reveal themselves (single panel at a time).
import { useEffect, useRef, useState } from 'preact/hooks';
import { Brush, Check, Dices, ImageOff, Maximize2, Pencil, PencilLine, Trophy, X } from 'lucide-preact';
import {
  Avatar,
  DoneWall,
  DrawingCanvas,
  ExpandableText,
  KeepsakeButton,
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
import type { HowSteps } from '../../client/kit';
import { hostPlayer, hostScreen } from '../../client/cast/withHost';
import { moment, useHost } from './cast';
import type { Lobby } from '../../shared/types';
import type { CscAction, CscView, Panel, Source, StripView } from './logic';
import { MAX_PROMPT_CHARS, PANEL_ASPECT, PANELS, rankStrips, tallyDelays } from './constants';
import { PREMISES } from './content';
import { stripKeepsake } from './keepsake';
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

/** A finished strip, all panels shown (phone vote options, tally). `compact` is the thumbnail used on the TV tally. */
function Strip({ strip, assets, compact }: { strip: StripView; assets: AssetMap; compact?: boolean }) {
  return (
    <figure class={`cs-strip${compact ? ' is-compact' : ''}`}>
      <Caption>{strip.prompt}</Caption>
      <div class="cs-row">
        {strip.panels.map((p, i) => (
          <PanelBox key={i} asset={p.asset} assets={assets} />
        ))}
      </div>
    </figure>
  );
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
  return <DoneWall lobby={lobby} ids={ids} done={view.phase === 'vote' ? view.voted : view.done} size={size} named={ids.length <= 8} />;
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
  if (idx < 0) return <LookUp lobby={lobby} words="Curtains up soon" />;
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
  if (idx < 0) return <div class="g-center"><p class="g-call cs-call">The show begins in a moment…</p></div>;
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

/** Server-clock reveal schedule for Tally: last place first, 750ms fast, 1s podium (top 3), 1.5s before 1st. */
function useTallySchedule(view: CscView) {
  const ranked = rankStrips(view.strips ?? [], view.counts);
  const delays = tallyDelays(ranked.length);
  const now = useServerNow(100);
  const reduced = typeof window !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const startAt = view.tallyAt ?? now;
  const isShown = (i: number) => reduced || now >= startAt + (delays[i] ?? 0);
  const shownCount = ranked.reduce((n, _, i) => n + (isShown(i) ? 1 : 0), 0);
  const allShown = ranked.length === 0 || isShown(0);
  return { ranked, isShown, shownCount, allShown, reduced };
}

function voterNames(ids: readonly string[], lobby: Lobby): string[] {
  return ids.map((id) => playerOf(lobby, id)?.name ?? 'Someone');
}

/** Voter punches: overlapping mini badges on the TV card corner, or named chips on the phone. */
function VoterList({ ids, lobby, screen }: { ids: readonly string[]; lobby: Lobby; screen: boolean }) {
  if (!ids.length) return screen ? null : <p class="g-muted cs-voters-none">No votes</p>;
  const names = voterNames(ids, lobby);
  if (screen) {
    const shown = ids.slice(0, ids.length > 5 ? 4 : 5);
    const more = ids.length - shown.length;
    return (
      <span class="cs-voter-row" role="img" aria-label={`Voted by ${names.join(', ')}`}>
        {shown.map((id) => {
          const p = playerOf(lobby, id);
          return <Avatar key={id} name={p?.name ?? '?'} color={p?.color ?? '#9aa5b1'} size={u(4.2)} />;
        })}
        {more > 0 && <span class="cs-voter-more">+{more}</span>}
      </span>
    );
  }
  return (
    <div class="cs-voters" aria-label={`Voted by ${names.join(', ')}`}>
      <span class="eyebrow">Votes</span>
      <ul class="cs-voter-chips">
        {ids.map((id) => {
          const p = playerOf(lobby, id);
          return (
            <li key={id} class="cs-voter-chip">
              <Avatar name={p?.name ?? '?'} color={p?.color ?? '#9aa5b1'} size="24px" />
              <span>{p?.name ?? 'Someone'}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Phone view (when a TV is connected): shows who voted for each strip you worked on, synced with the TV reveal. */
function YourVotes({ view, lobby, me, assets }: { view: CscView; lobby: Lobby; me: string; assets: AssetMap }) {
  const { ranked, isShown, allShown } = useTallySchedule(view);
  const mine = ranked
    .map((entry, idx) => ({ ...entry, idx }))
    .filter(({ strip, idx }) => {
      if (!isShown(idx)) return false;
      const votes = view.voters?.[strip.id] ?? [];
      if (!votes.length) return false;
      return (!strip.auto && strip.id === me) || strip.panels.some((p) => p.by === me && p.asset);
    });

  if (!mine.length) {
    return (
      <section class="cs-body cs-yours-wait">
        <LookUp lobby={lobby} words="Votes are in" />
        {allShown && <p class="g-muted cs-no-votes">No votes on your strips this time—still fine work!</p>}
      </section>
    );
  }

  return (
    <section class="cs-body g-stack cs-yours">
      <span class="eyebrow">Who applauded your strips</span>
      <ul class="cs-your-list">
        {mine.map(({ strip }) => {
          const did: string[] = [];
          if (!strip.auto && strip.id === me) did.push('wrote the premise');
          strip.panels.forEach((p, i) => p.by === me && p.asset && did.push(`drew panel ${i + 1}`));
          const voters = view.voters?.[strip.id] ?? [];
          return (
            <li key={strip.id} class="cs-your-card k-pop">
              <p class="cs-your-prompt">{strip.prompt}</p>
              <p class="cs-your-role">You {did.join(' and ')}</p>
              <VoterList ids={voters} lobby={lobby} screen={false} />
              <StripKeepsake strip={strip} assets={assets} lobby={lobby} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Every strip with its votes, revealed from last place up to first in a single-column top-anchored stack. */
function Tally({ view, assets, lobby, screen }: { view: CscView; assets: AssetMap; lobby: Lobby; screen: boolean }) {
  const { ranked, isShown, shownCount, reduced } = useTallySchedule(view);
  useSfxCue(shownCount, (n) => {
    if (!n || reduced) return;
    const idx = ranked.length - n;
    if (idx === 0) {
      play('winner');
    } else if (idx === 1) {
      play('award', { pitch: 2 });
    } else if (idx === 2) {
      play('award', { pitch: 0 });
    } else {
      sfx.play('count', { n });
    }
  });
  const visible = ranked.filter((_, i) => isShown(i));
  const list = (
    <ol class={screen ? 'cs-tally' : 'cs-tally is-phone'}>
      {visible.map(({ strip, votes, place }) => {
        const voters = view.voters?.[strip.id] ?? [];
        return (
          <li key={strip.id} class={`cs-rank${place === 1 && votes > 0 ? ' is-top' : ''} is-shown`}>
            <span class="cs-votes" role="img" aria-label={`${votes} ${votes === 1 ? 'vote' : 'votes'}`}>
              {votes}
            </span>
            <Strip strip={strip} assets={assets} compact={screen} />
            <VoterList ids={voters} lobby={lobby} screen={screen} />
            {!screen && <StripKeepsake strip={strip} assets={assets} lobby={lobby} />}
          </li>
        );
      })}
    </ol>
  );
  return screen ? (
    <section class="cs-stage is-fill">
      <p class="g-title">And the votes are in!</p>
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
  const ideas = view.ideas ?? PREMISES;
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
          placeholder="A snail opens a royal delivery service…"
          aria-label="Comic idea"
          value={text}
          disabled={sent}
          onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
        />
        {!sent && (
          <button type="button" class="cs-dice" aria-label="Give me an idea" onClick={() => setText(ideas[Math.floor(Math.random() * ideas.length)])}>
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

/** What to draw from: the premise (expanded by default, collapsible if long) or a thumbnail of the previous panel. */
function Brief({ src, assets }: { src: Source | null; assets: AssetMap }) {
  const [open, setOpen] = useState(false);
  if (!src) return null;
  if (src.kind === 'prompt') return <ExpandableText key={src.text} text={src.text} class="cs-brief" label="comic idea" />;
  return (
    <button
      type="button"
      class={`cs-brief cs-brief-panel${open ? ' is-open' : ''}`}
      aria-expanded={open}
      aria-label={open ? 'Close previous panel' : 'Expand previous panel'}
      onClick={() => setOpen((o) => !o)}
    >
      <PanelBox asset={src.asset} assets={assets} />
      <span class="cs-brief-icon" aria-hidden="true">
        {open ? <X strokeWidth={2.5} /> : <Maximize2 strokeWidth={2.5} />}
      </span>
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
        <span class="eyebrow">{src?.kind === 'prompt' ? 'Illustrate this idea' : 'What happens next?'}</span>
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

/** The small share button for one strip: a picture of the premise and its three panels. Phones only. */
function StripKeepsake({ strip, assets, lobby }: { strip: StripView; assets: AssetMap; lobby: Lobby }) {
  return <KeepsakeButton class="cs-keep" label="Share this strip" make={() => stripKeepsake(strip.prompt, strip.panels, assets, lobby)} />;
}

function VoteStep({ view, send, assets, me }: { view: CscView; send(a: CscAction): void; assets: AssetMap; me: string }) {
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
      media: (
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
      <div class="cs-vote">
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
  const { allShown } = useTallySchedule(view);
  const body = (() => {
    switch (view.phase) {
      case 'prompt':
        return <PromptStep view={view} send={send} lobby={lobby} />;
      case 'draw':
        return <DrawStep key={view.round} view={view} send={send} assets={assets} lobby={lobby} />;
      case 'reveal':
        return <section class="cs-body">{screenOn ? <LookUp lobby={lobby} words="Watch the show" /> : <RevealPhone view={view} assets={assets} lobby={lobby} />}</section>;
      case 'vote':
        return <VoteStep view={view} send={send} assets={assets} me={me} />;
      case 'tally':
      default:
        return screenOn ? <YourVotes view={view} lobby={lobby} me={me} assets={assets} /> : <section class="cs-body"><Tally view={view} assets={assets} lobby={lobby} screen={false} /></section>;
    }
  })();
  // Where this player's points came from: theirs only, on the tally page once the reveal finishes.
  const earned = view.phase === 'tally' && allShown ? (view.you?.earned ?? []) : [];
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
  const assets = useAssets(assetIds(view));
  switch (view.phase) {
    case 'prompt':
    case 'draw':
    case 'vote': {
      const active = view.players.length - view.gone.length;
      const total = view.phase === 'prompt' ? view.promptMs : view.phase === 'draw' ? view.drawMs : 40_000;
      const title =
        view.phase === 'prompt'
          ? 'Dream up a comic idea on your phone'
          : view.phase === 'draw'
            ? 'Draw your panel on your phone'
            : 'Cast your vote on your phone';
      return (
        <section class="cs-stage cs-center">
          {view.phase === 'draw' && <RoundDots round={view.round} rounds={PANELS} noun="Panel" size={u(2.4)} />}
          <p class="g-title">{title}</p>
          <Timer deadline={view.deadline} total={total} size="m" />
          <Done view={view} lobby={lobby} size={u(active > 12 ? 5.5 : 8)} />
        </section>
      );
    }
    case 'reveal':
      return <RevealScreen view={view} assets={assets} lobby={lobby} />;
    case 'tally':
    default:
      return <Tally view={view} assets={assets} lobby={lobby} screen />;
  }
}

const steps: HowSteps = [
  { icon: PencilLine, text: 'Type one sentence to start a comic.' },
  { icon: Brush, text: 'Draw what happens next in three stories.' },
  { icon: Trophy, text: 'Vote for your favourite. Votes win points.' },
];

/** What to do right now, per phase (ClientGameModule.now): the same words for everyone. */
const NOW: Record<CscView['phase'], string | null> = {
  prompt: 'Type one sentence to start a comic. Someone else will draw it.',
  draw: 'Look at the last panel, then draw what happens next.',
  reveal: 'Watch every comic strip, panel by panel.',
  vote: 'Vote for your favourite comic strip, but not the one you started.',
  tally: 'See which comic strips won the votes.',
  done: null,
};
/** The first panel has only the sentence to go on. */
const now = (view: CscView) => (view.phase === 'draw' && view.round === 1 ? 'Draw the first panel for the sentence on your phone.' : NOW[view.phase]);

function Rules() {
  return (
    <RulesSheet
      story="Welcome to the royal drawing room, friends! Father swears he once drew a masterpiece, though we all agreed it was a little bit of an ugly horse. Tonight, every comic strip starts with one idea from one of you, and with four or more of you, nobody gets to finish their own. Pass it down the table and let's see what kind of trouble it turns into."
      how={[
        'First, everyone dreams up the opening idea for a comic and types it as a sentence.',
        `Next, you receive a fellow guest's premise and draw the first panel. From there, you only see the panel just before yours and draw what happens next. Every strip runs ${PANELS} panels long.`,
        'When the ink dries, we enjoy every strip together, then vote for our favourite. Naturally, you may not vote for your own premise.',
      ]}
      scoring={['Everyone who lent a hand—or a pencil—to a strip scores for each vote it wins. A blank panel earns nothing.']}
    />
  );
}

export default { Player: hostPlayer(Player, useHost), Screen: hostScreen(Screen, useHost), Rules, steps, now, welcome: moment } satisfies ClientGameModule;
