// Conspiracy Board UI. Motif: pinned Polaroids on toasted cork connected by crimson string,
// red-marker circles over evidence, and tilted crimson Operation Stamps.
import { useRef, useState } from 'preact/hooks';
import {
  Check,
  Download,
  Lock,
  Shuffle,
  Upload,
} from 'lucide-preact';
import {
  Avatar,
  DoneWall,
  DrawingCanvas,
  LookUp,
  PlayerChip,
  PointsNote,
  RevealStage,
  RoundDots,
  RulesSheet,
  StrokeView,
  Timer,
  Vote,
  playerOf,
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
import type { Lobby } from '../../shared/types';
import type {
  CaseBoardView,
  CbAction,
  CbView,
  EvidenceRef,
} from './logic';
import { HOUSE_CARD_MAP, type CardShape } from './content';
import { exportBoardPng } from './exportBoard';
import { compressEvidencePhoto } from './photo';
import {
  CASE_VOTE_MS,
  FINALE_MS,
  GRAND_VOTE_MS,
  MARKER_COLOR,
  MAX_GRAND_CHARS,
  MAX_HEADLINE_CHARS,
  MAX_MARK_STROKES,
} from './rules';
import { play } from './sfx';
import './ui.css';

// ---------- Shared helpers ----------

function useCbCues(view: CbView) {
  useSfxCount(view.done.length);
  useSfxCue(`${view.phase}:${view.sub ?? ''}`, (key) => {
    if (key === 'case-vote:show') play('string');
    else if (key === 'case-vote:tally') play('stamp');
    else if (key === 'grand-vote:') play('string');
    else if (key === 'finale:') play('caseClosed');
  });
}

function assetIds(view: CbView): string[] {
  const ids = new Set<string>();
  const addRef = (r: EvidenceRef | null | undefined) => {
    if (r?.kind === 'upload') ids.add(r.assetId);
  };
  addRef(view.you?.clue);
  view.you?.markTask?.photos.forEach(addRef);
  view.you?.headlineTask?.photos.forEach(addRef);
  if (view.you?.headlineTask?.markAsset) ids.add(view.you.headlineTask.markAsset);

  view.caseVote?.cases.forEach((c) => {
    c.photos.forEach(addRef);
    if (c.markAsset) ids.add(c.markAsset);
  });

  view.topCases.forEach((c) => {
    c.photos.forEach(addRef);
    if (c.markAsset) ids.add(c.markAsset);
  });

  view.grand?.theories?.forEach((t) => addRef(t.photo));
  return [...ids];
}

function HouseSvgShape({ s }: { s: CardShape }) {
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

function EvidencePhoto({
  evidence,
  assets,
  markAsset,
  animateStrokes,
}: {
  evidence: EvidenceRef;
  assets: AssetMap;
  markAsset?: string | null;
  animateStrokes?: number | boolean;
}) {
  const drawing = markAsset ? (assets[markAsset] as Drawing | undefined) : undefined;
  let inner;
  if (evidence.kind === 'upload') {
    const src = assets[evidence.assetId];
    inner =
      typeof src === 'string' ? (
        <img class="cb-photo-img" src={src} alt="Uploaded evidence" />
      ) : (
        <div class="cb-photo-loading" aria-label="Loading evidence" />
      );
  } else {
    const card = HOUSE_CARD_MAP[evidence.cardId];
    inner = card ? (
      <svg class="cb-house-svg" viewBox="0 0 100 100" role="img" aria-label={card.label} style={{ background: card.bg }}>
        {card.shapes.map((sh, i) => (
          <HouseSvgShape key={i} s={sh} />
        ))}
      </svg>
    ) : (
      <div class="cb-photo-loading" />
    );
  }

  return (
    <div class="cb-photo-well">
      {inner}
      {drawing && <StrokeView drawing={drawing} aspect={1} paper="transparent" animate={animateStrokes} class="cb-mark-strokes" />}
    </div>
  );
}

/** Polaroid frame motif: warm white border, thicker bottom chin, top pin or tape, optional stamp. */
function EvidenceMedia({
  evidence,
  assets,
  markAsset,
  animateStrokes,
  caption,
  stamp,
  pin = 'pin',
  tilt = 0,
  class: cls,
}: {
  evidence: EvidenceRef;
  assets: AssetMap;
  markAsset?: string | null;
  animateStrokes?: number | boolean;
  caption?: string;
  stamp?: string;
  pin?: 'pin' | 'tape';
  tilt?: number;
  class?: string;
}) {
  const fallbackLabel = evidence.kind === 'house' ? HOUSE_CARD_MAP[evidence.cardId]?.label : undefined;
  const shownCaption = caption ?? fallbackLabel;
  return (
    <figure class={`cb-polaroid${cls ? ` ${cls}` : ''}`} style={tilt ? { '--cb-tilt': `${tilt}deg` } : undefined}>
      <span class={pin === 'tape' ? 'cb-tape' : 'cb-pin'} aria-hidden="true" />
      <EvidencePhoto evidence={evidence} assets={assets} markAsset={markAsset} animateStrokes={animateStrokes} />
      {stamp && (
        <span class="cb-stamp" aria-label={stamp}>
          {stamp}
        </span>
      )}
      {shownCaption && <figcaption class="cb-chin">{shownCaption}</figcaption>}
    </figure>
  );
}

function RedStringBridge({ vertical }: { vertical?: boolean }) {
  return (
    <svg
      class={`cb-string-bridge${vertical ? ' is-vert' : ''}`}
      viewBox={vertical ? '0 0 40 60' : '0 0 120 36'}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        d={vertical ? 'M20 4 Q28 30 20 56' : 'M4 10 Q60 32 116 10'}
        fill="none"
        stroke="var(--cb-string)"
        stroke-width="3.5"
        stroke-linecap="round"
      />
    </svg>
  );
}

function Done({ view, lobby, size }: { view: CbView; lobby: Lobby; size: string }) {
  const ids = view.players.filter((p) => !view.gone.includes(p));
  return <DoneWall lobby={lobby} ids={ids} done={view.done} size={size} named={ids.length <= 8} />;
}

function DoneMark() {
  return (
    <span class="cb-sent" role="img" aria-label="Locked in">
      <Check strokeWidth={3.5} aria-hidden="true" />
    </span>
  );
}

function phaseTotalMs(view: CbView): number {
  if (view.phase === 'drop' || view.phase === 'grand-photo') return view.dropMs;
  if (view.phase === 'mark') return view.markMs;
  if (view.phase === 'headline' || view.phase === 'grand-write') return view.writeMs;
  if (view.phase === 'case-vote') return CASE_VOTE_MS;
  if (view.phase === 'grand-vote') return GRAND_VOTE_MS;
  return FINALE_MS;
}

function TopCaseStrip({ topCases }: { topCases: CaseBoardView[] }) {
  if (topCases.length === 0) return null;
  return (
    <div class="cb-top-strip" aria-label="Top 3 Conspiracies">
      {topCases.map((c, idx) => (
        <div key={c.id} class="cb-top-pill">
          <span class="cb-top-rank">#{idx + 1}</span>
          <span class="cb-top-text">{c.headline}</span>
        </div>
      ))}
    </div>
  );
}

// ---------- Phone steps (one job per screen) ----------

function ClueDropStep({
  view,
  send,
  assets,
  lobby,
  grand,
}: {
  view: CbView;
  send(a: CbAction): void;
  assets: AssetMap;
  lobby: Lobby;
  grand: boolean;
}) {
  const clue = view.you?.clue ?? null;
  const locked = !!view.you?.locked;
  const roundNum = grand ? 2 : 0;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File | undefined) => {
    if (!file || locked) return;
    setError(null);
    setBusy(true);
    try {
      const dataUrl = await compressEvidencePhoto(file);
      play('shutter');
      send({ type: 'upload', round: roundNum, dataUrl });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not use that photo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section class={`cb-page cb-drop${grand ? ' is-grand' : ''}`}>
      <div class="cb-head">
        {grand ? <RoundDots round={2} rounds={2} noun="Round" /> : <span class="eyebrow">Setup · Pin Clue</span>}
        <Timer deadline={view.deadline} total={view.dropMs} />
      </div>
      <p class="cb-instruct">
        {grand
          ? 'Upload a new Mastermind photo (or deal a card) behind all 3.'
          : 'Pin 1 clue to start the board.'}
      </p>
      {grand && <TopCaseStrip topCases={view.topCases} />}
      {error && <p class="cb-err">{error}</p>}
      <div class="cb-single-slot">
        {clue ? (
          <EvidenceMedia
            evidence={clue}
            assets={assets}
            caption={grand && clue.kind === 'upload' ? 'THE MASTERMIND' : undefined}
            pin="pin"
            tilt={-1.5}
          />
        ) : (
          <div class="cb-slot-empty">
            <span>{busy ? 'Shrinking…' : grand ? 'New Mastermind Photo' : 'Your Clue'}</span>
          </div>
        )}
        {!locked && (
          <div class="cb-slot-actions">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              class="cb-file-input"
              aria-label="Upload photo"
              onChange={(e) => {
                const inp = e.currentTarget as HTMLInputElement;
                void handleFile(inp.files?.[0]);
                inp.value = '';
              }}
            />
            <button
              type="button"
              class="btn btn-s cb-slot-btn"
              aria-label="Upload photo"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              <Upload aria-hidden="true" size={20} />
              <span>Upload</span>
            </button>
            <button
              type="button"
              class="btn btn-s cb-slot-btn"
              aria-label="Deal House Card"
              disabled={busy}
              onClick={() => {
                play('pin');
                send({ type: 'house', round: roundNum });
              }}
            >
              <Shuffle aria-hidden="true" size={20} />
              <span>Deal Card</span>
            </button>
          </div>
        )}
      </div>
      <div class="cb-dock">
        {locked ? (
          <>
            <DoneMark />
            {!lobby.screenConnected && <Done view={view} lobby={lobby} size="32px" />}
          </>
        ) : (
          <button
            type="button"
            class="btn btn-primary btn-block"
            disabled={!clue || busy}
            onClick={() => {
              play('pin');
              send({ type: 'lockClue', round: roundNum });
            }}
          >
            <Lock aria-hidden="true" size={20} />
            <span>{grand ? 'Pin Mastermind' : 'Lock In Clue'}</span>
          </button>
        )}
      </div>
    </section>
  );
}

function MarkStep({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const sentRef = useRef(false);
  const latest = useRef(strokes);
  latest.current = strokes;
  const sent = !!view.you?.submitted || sentRef.current;
  const task = view.you?.markTask;

  const submit = () => {
    if (sentRef.current || view.you?.submitted) return;
    sentRef.current = true;
    send({ type: 'markDraw', round: 1, strokes: latest.current });
  };

  useDraft(strokes, (st) => send({ type: 'draft', round: 1, phase: 'mark', strokes: st }), {
    deadline: view.deadline,
    enabled: !sent,
  });

  const left = Math.max(0, MAX_MARK_STROKES - strokes.length);

  return (
    <section class={`cb-page cb-mark-draw${sent ? ' is-sent' : ''}`}>
      <div class="cb-head">
        <RoundDots round={1} rounds={2} noun="Round" />
        <span class="cb-stroke-dots" role="img" aria-label={`${left} of ${MAX_MARK_STROKES} strokes left`}>
          {Array.from({ length: MAX_MARK_STROKES }, (_, i) => (
            <span key={i} class={`cb-stroke-dot${i < left ? ' is-on' : ''}`} />
          ))}
        </span>
        <Timer deadline={view.deadline} total={view.markMs} onExpire={submit} />
      </div>
      <p class="cb-instruct">Circle what links this clue to the paired photo.</p>
      {task && (
        <div class="cb-link-banner">
          <span class="cb-link-label">Connected to</span>
          <div class="cb-link-thumb">
            <EvidencePhoto evidence={task.photos[1]} assets={assets} />
          </div>
          {task.photos[1].kind === 'house' && (
            <span class="cb-link-name">{HOUSE_CARD_MAP[task.photos[1].cardId]?.label}</span>
          )}
          <RedStringBridge />
        </div>
      )}
      <div class="cb-draw-stage">
        {task && (
          <div class="cb-draw-underlay" aria-hidden="true">
            <EvidencePhoto evidence={task.photos[0]} assets={assets} />
          </div>
        )}
        <DrawingCanvas
          aspect={1}
          paper="transparent"
          colors={[MARKER_COLOR]}
          maxStrokes={MAX_MARK_STROKES}
          widths={[10, 18]}
          strokes={strokes}
          onChange={setStrokes}
          disabled={sent}
          tools={!sent}
          label="Mark up the evidence photo"
        />
      </div>
      <div class="cb-dock">
        {sent ? (
          <>
            <DoneMark />
            {!lobby.screenConnected && <Done view={view} lobby={lobby} size="32px" />}
          </>
        ) : (
          <button
            type="button"
            class={`btn ${strokes.length ? 'btn-primary' : 'btn-ghost'} btn-block`}
            onClick={submit}
          >
            {strokes.length ? 'Submit Marks' : 'Leave Unmarked'}
          </button>
        )}
      </div>
    </section>
  );
}

function HeadlineStep({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const [text, setText] = useState('');
  const sent = !!view.you?.submitted;
  const task = view.you?.headlineTask;
  const clean = text.trim();

  useDraft(clean, (t) => send({ type: 'draft', round: 1, phase: 'headline', text: t }), {
    deadline: view.deadline,
    enabled: !sent && !!task,
  });

  return (
    <section class="cb-page cb-leak-write">
      <div class="cb-head">
        <RoundDots round={1} rounds={2} noun="Round" />
        <Timer deadline={view.deadline} total={view.writeMs} />
      </div>
      <p class="cb-instruct">Write the conspiracy headline linking these clues.</p>
      {task && (
        <div class="cb-pair">
          <EvidenceMedia evidence={task.photos[0]} assets={assets} markAsset={task.markAsset} pin="pin" tilt={-2} />
          <RedStringBridge />
          <EvidenceMedia evidence={task.photos[1]} assets={assets} pin="tape" tilt={2} />
        </div>
      )}
      <div class="cb-field">
        <textarea
          class="input cb-textarea"
          maxLength={MAX_HEADLINE_CHARS}
          placeholder="Headline connecting these clues..."
          aria-label="Conspiracy headline"
          value={text}
          disabled={sent}
          onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
        />
      </div>
      <div class="cb-dock">
        {sent ? (
          <>
            <DoneMark />
            {!lobby.screenConnected && <Done view={view} lobby={lobby} size="32px" />}
          </>
        ) : (
          <button
            type="button"
            class="btn btn-primary btn-block"
            disabled={!clean || !task}
            onClick={() => {
              if (clean && task) {
                play('stamp');
                send({ type: 'writeHeadline', round: 1, text: clean });
              }
            }}
          >
            Pin Conspiracy
          </button>
        )}
      </div>
    </section>
  );
}

function useCaseShowIndex(view: CbView): number {
  const now = useServerNow(200);
  const cv = view.caseVote;
  if (!cv || view.revealAt === null) return 0;
  const elapsed = now - view.revealAt;
  if (elapsed < 0) return -1;
  return Math.min(cv.cases.length - 1, Math.floor(elapsed / cv.showMs));
}

function CaseVotePhone({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const cv = view.caseVote!;
  const showIdx = useCaseShowIndex(view);
  const [ranking, setRanking] = useState<string[]>([]);

  if (view.sub === 'show') {
    if (lobby.screenConnected) {
      return (
        <section class="cb-page cb-center-body">
          <LookUp lobby={lobby} words="Inspect the conspiracies" />
        </section>
      );
    }
    const board = showIdx >= 0 ? cv.cases[showIdx] : cv.cases[0];
    return (
      <section class="cb-page">
        <div class="cb-head">
          <RoundDots round={Math.max(1, showIdx + 1)} rounds={cv.cases.length} noun="Case" />
          <span class="eyebrow">Evidence Review</span>
        </div>
        {board && (
          <div class="cb-show-case" key={board.id}>
            <div class="cb-pair">
              <EvidenceMedia evidence={board.photos[0]} assets={assets} markAsset={board.markAsset} animateStrokes={1100} pin="pin" tilt={-2} />
              <RedStringBridge />
              <EvidenceMedia evidence={board.photos[1]} assets={assets} pin="tape" tilt={2} />
            </div>
            <div class="cb-headline-card k-pop">
              <p class="cb-headline-text">{board.headline}</p>
            </div>
          </div>
        )}
      </section>
    );
  }

  if (view.sub === 'tally') {
    if (lobby.screenConnected) {
      return (
        <section class="cb-page cb-center-body">
          <LookUp lobby={lobby} words="Top 3 advance!" />
          <PointsNote lines={view.you?.earned ?? []} />
        </section>
      );
    }
    return (
      <section class="cb-page">
        <div class="cb-head">
          <RoundDots round={1} rounds={2} noun="Round" />
          <span class="eyebrow">Top 3 Advance</span>
        </div>
        <ul class="cb-tally-list">
          {cv.cases.map((c) => (
            <li key={c.id} class={`cb-tally-card${c.topRank ? ' is-win' : ' is-archived'}`}>
              <div class="g-spread">
                <span class="cb-rank-tag">{c.topRank ? `#${c.topRank} Advancing` : 'Archived'}</span>
                <span class="cb-vote-badge">{c.rankScore ?? 0}</span>
              </div>
              <p class="cb-tally-headline">{c.headline}</p>
              <div class="cb-tally-authors">
                {c.marker && <PlayerChip lobby={lobby} id={c.marker} size="24px" />}
                {c.writer && <PlayerChip lobby={lobby} id={c.writer} size="24px" />}
              </div>
            </li>
          ))}
        </ul>
        <PointsNote lines={view.you?.earned ?? []} />
      </section>
    );
  }

  const submitted = view.you?.caseVote ?? null;
  const needed = view.you?.ranksNeeded ?? 0;
  const banned = new Set(view.you?.bannedCaseIds ?? []);
  const activePick = submitted ?? ranking;

  const togglePick = (id: string) => {
    if (submitted || banned.has(id)) return;
    setRanking((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= needed) return [...prev.slice(0, needed - 1), id];
      return [...prev, id];
    });
  };

  const nextRank = activePick.length + 1;
  const instruct =
    needed === 1
      ? 'Tap your favorite conspiracy.'
      : `Tap your top ${needed} conspiracies in order (#1-${needed}).`;

  return (
    <section class="cb-page">
      <div class="cb-head">
        <RoundDots round={1} rounds={2} noun="Round" />
        <Timer deadline={view.deadline} total={CASE_VOTE_MS} />
      </div>
      <p class="cb-instruct">{instruct}</p>
      <div class="cb-rank-list" role="group" aria-label="Rank best conspiracies">
        {cv.cases.map((c) => {
          const isBanned = banned.has(c.id);
          const rankIdx = activePick.indexOf(c.id);
          const rank = rankIdx >= 0 ? rankIdx + 1 : null;
          return (
            <button
              key={c.id}
              type="button"
              class={`cb-rank-card${rank ? ' is-picked' : ''}`}
              disabled={isBanned || !!submitted}
              aria-pressed={rank !== null}
              onClick={() => togglePick(c.id)}
            >
              <div class="cb-rank-thumbs">
                <div class="cb-rank-thumb">
                  <EvidencePhoto evidence={c.photos[0]} assets={assets} markAsset={c.markAsset} />
                </div>
                <div class="cb-rank-thumb">
                  <EvidencePhoto evidence={c.photos[1]} assets={assets} />
                </div>
              </div>
              <span class="cb-rank-headline">{c.headline}</span>
              {rank !== null ? (
                <span class="cb-rank-badge">#{rank}</span>
              ) : isBanned ? (
                <Lock size={18} class="cb-own-lock" aria-label="Yours" />
              ) : null}
            </button>
          );
        })}
      </div>
      <div class="cb-dock">
        {submitted ? (
          <>
            <DoneMark />
            {!lobby.screenConnected && <Done view={view} lobby={lobby} size="32px" />}
          </>
        ) : (
          <button
            type="button"
            class="btn btn-primary btn-block"
            disabled={ranking.length !== needed}
            onClick={() => {
              if (ranking.length === needed) {
                play('pin');
                send({ type: 'caseVote', round: 1, ranking });
              }
            }}
          >
            {ranking.length === needed
              ? needed === 1
                ? 'Lock In Vote'
                : `Lock In Top ${needed}`
              : `Pick #${nextRank} of ${needed}`}
          </button>
        )}
      </div>
    </section>
  );
}

function GrandWriteStep({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const [text, setText] = useState('');
  const sent = !!view.you?.submitted;
  const clean = text.trim();
  const clue = view.you?.clue;

  useDraft(clean, (t) => send({ type: 'draft', round: 2, phase: 'grand-write', text: t }), {
    deadline: view.deadline,
    enabled: !sent,
  });

  return (
    <section class="cb-page cb-master-write">
      <div class="cb-head">
        <RoundDots round={2} rounds={2} noun="Round" />
        <Timer deadline={view.deadline} total={view.writeMs} />
      </div>
      <p class="cb-instruct">Write the Grand Story tying all 3 conspiracies to your photo.</p>
      {clue && (
        <div class="cb-master-preview">
          <EvidenceMedia
            evidence={clue}
            assets={assets}
            caption={clue.kind === 'upload' ? 'THE MASTERMIND' : undefined}
            pin="pin"
          />
        </div>
      )}
      <TopCaseStrip topCases={view.topCases} />
      <div class="cb-field">
        <textarea
          class="input cb-textarea"
          maxLength={MAX_GRAND_CHARS}
          placeholder="How does your photo explain all 3 conspiracies?"
          aria-label="Grand Conspiracy story"
          value={text}
          disabled={sent}
          onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
        />
      </div>
      <div class="cb-dock">
        {sent ? (
          <>
            <DoneMark />
            {!lobby.screenConnected && <Done view={view} lobby={lobby} size="32px" />}
          </>
        ) : (
          <button
            type="button"
            class="btn btn-primary btn-block"
            disabled={!clean}
            onClick={() => clean && send({ type: 'grandWrite', round: 2, text: clean })}
          >
            Pin Grand Conspiracy
          </button>
        )}
      </div>
    </section>
  );
}

function GrandVoteStep({ view, send, assets }: { view: CbView; send(a: CbAction): void; assets: AssetMap }) {
  const theories = view.grand?.theories ?? [];
  const ownId = view.you?.ownTheoryId;
  const options = theories.map((t) => {
    const own = t.id === ownId;
    return {
      id: t.id,
      disabled: own,
      label: (
        <span class="cb-grand-opt">
          <span class="cb-grand-thumb">
            <EvidencePhoto evidence={t.photo} assets={assets} />
          </span>
          <span class="cb-grand-copy">{t.text}</span>
          {own && <Lock size={18} class="cb-own-lock" aria-label="Yours" />}
        </span>
      ),
    };
  });
  return (
    <section class="cb-page">
      <div class="cb-head">
        <RoundDots round={2} rounds={2} noun="Round" />
        <Timer deadline={view.deadline} total={GRAND_VOTE_MS} />
      </div>
      <p class="cb-instruct">Vote for the Grand Conspiracy (Double Points).</p>
      <Vote
        options={options}
        value={view.you?.grandVote}
        onVote={(choice) => send({ type: 'grandVote', round: 2, choice })}
        label="Grand Conspiracy"
      />
    </section>
  );
}

function FinaleView({
  view,
  assets,
  lobby,
  screen,
}: {
  view: CbView;
  assets: AssetMap;
  lobby: Lobby;
  screen: boolean;
}) {
  const grand = view.grand!;
  const theories = grand.theories ?? [];
  const canon = theories.find((t) => t.id === grand.canonId) ?? theories[0];
  const authorName = canon?.by ? (playerOf(lobby, canon.by)?.name ?? 'Royal Court') : 'Royal Court';
  const [saving, setSaving] = useState(false);

  const onSavePng = async () => {
    if (saving || !canon) return;
    setSaving(true);
    try {
      await exportBoardPng({
        masterPhoto: canon.photo,
        topCases: view.topCases,
        canonTheory: canon.text,
        canonAuthor: authorName,
        assets,
      });
    } finally {
      setSaving(false);
    }
  };

  if (screen) {
    return (
      <section class="cb-screen cb-finale-screen">
        <div class="cb-screen-top">
          <span class="eyebrow">Grand Conspiracy</span>
          <Timer deadline={view.deadline} total={FINALE_MS} quiet />
        </div>
        <GrandBoardWeb
          topCases={view.topCases}
          centerPhoto={canon?.photo ?? null}
          assets={assets}
          stamp="CASE CLOSED"
        />
        {canon && (
          <div class="cb-canon-banner k-pop">
            <p class="cb-canon-quote">“{canon.text}”</p>
            <div class="cb-canon-by">
              {canon.by && <PlayerChip lobby={lobby} id={canon.by} size={u(4.5)} />}
              <span class="cb-vote-badge">{canon.votes ?? 0} votes</span>
            </div>
          </div>
        )}
      </section>
    );
  }

  return (
    <section class="cb-page cb-finale-phone">
      <div class="cb-head">
        <span class="eyebrow">Grand Conspiracy</span>
        <Timer deadline={view.deadline} total={FINALE_MS} quiet />
      </div>
      {lobby.screenConnected ? (
        <div class="cb-finale-lookup">
          <LookUp lobby={lobby} words="Case closed" />
        </div>
      ) : (
        <div class="cb-canon-card">
          <span class="cb-stamp is-static">CASE CLOSED</span>
          {canon && <EvidenceMedia evidence={canon.photo} assets={assets} pin="pin" />}
          {canon && (
            <>
              <p class="cb-canon-quote">“{canon.text}”</p>
              {canon.by && <PlayerChip lobby={lobby} id={canon.by} size="28px" />}
            </>
          )}
        </div>
      )}
      <PointsNote lines={view.you?.earned ?? []} />
      <div class="cb-dock">
        <button type="button" class="btn btn-primary btn-block" disabled={saving || !canon} onClick={() => void onSavePng()}>
          <Download aria-hidden="true" size={20} />
          <span>{saving ? 'Rendering…' : 'Save Board PNG'}</span>
        </button>
      </div>
    </section>
  );
}

// ---------- TV Corkboard layouts ----------

function GrandBoardWeb({
  topCases,
  centerPhoto,
  assets,
  stamp,
}: {
  topCases: CaseBoardView[];
  centerPhoto: EvidenceRef | null;
  assets: AssetMap;
  stamp?: string;
}) {
  // 3 Top Conspiracies across the top row connected down to the center Mastermind.
  const cols = Math.max(1, topCases.length);
  const xs = cols === 1 ? [50] : cols === 2 ? [25, 75] : [16.67, 50, 83.33];
  return (
    <div class="cb-web-board">
      <svg class="cb-web-strings" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {topCases.map((c, i) => (
          <line key={c.id} x1={50} y1={72} x2={xs[i]} y2={24} stroke="var(--cb-string)" stroke-width="0.65" />
        ))}
      </svg>
      <div class="cb-web-top-row" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {topCases.map((c, i) => (
          <div key={c.id} class="cb-web-pin">
            <EvidenceMedia
              evidence={c.photos[0]}
              assets={assets}
              markAsset={c.markAsset}
              caption={c.headline}
              stamp={`#${i + 1}`}
              pin="tape"
              tilt={i === 0 ? -3 : i === 2 ? 3 : 0}
            />
          </div>
        ))}
      </div>
      <div class="cb-web-center">
        {centerPhoto ? (
          <EvidenceMedia
            evidence={centerPhoto}
            assets={assets}
            caption={centerPhoto.kind === 'upload' ? 'THE MASTERMIND' : undefined}
            stamp={stamp}
            pin="pin"
          />
        ) : (
          <div class="cb-center-placeholder">
            <span class="cb-pin" aria-hidden="true" />
            <span>WHO IS BEHIND ALL 3?</span>
          </div>
        )}
      </div>
    </div>
  );
}

function ScreenCaseVote({ view, assets, lobby }: { view: CbView; assets: AssetMap; lobby: Lobby }) {
  const cv = view.caseVote!;
  const showIdx = useCaseShowIndex(view);
  useSfxCue(view.sub === 'show' ? showIdx : -1, (idx) => idx >= 0 && play('stamp', { delay: 950 }));

  if (view.sub === 'show') {
    const c = cv.cases[Math.max(0, showIdx)];
    return (
      <section class="cb-screen cb-mark-show-screen">
        <div class="cb-screen-top">
          <RoundDots round={Math.max(1, showIdx + 1)} rounds={cv.cases.length} noun="Case" size={u(2.2)} />
          <p class="g-title cb-screen-title">Built Conspiracies</p>
          <Timer deadline={view.deadline} total={cv.cases.length * cv.showMs} size="m" quiet />
        </div>
        {c && (
          <div class="cb-show-case-screen" key={c.id}>
            <div class="cb-screen-pair">
              <EvidenceMedia evidence={c.photos[0]} assets={assets} markAsset={c.markAsset} animateStrokes={1100} pin="pin" tilt={-3} />
              <RedStringBridge />
              <EvidenceMedia evidence={c.photos[1]} assets={assets} pin="tape" tilt={3} />
            </div>
            <div class="cb-headline-card k-pop">
              <p class="cb-headline-text">{c.headline}</p>
            </div>
          </div>
        )}
      </section>
    );
  }

  const isTally = view.sub === 'tally';
  const count = cv.cases.length;
  return (
    <section class="cb-screen cb-mark-grid-screen">
      <div class="cb-screen-top">
        <RoundDots round={1} rounds={2} noun="Round" size={u(2.2)} />
        <p class="g-title cb-screen-title">{isTally ? 'Top 3 Advance to Grand Conspiracy' : 'Vote 1: Rank Your Top 3 Conspiracies'}</p>
        {!isTally && <Timer deadline={view.deadline} total={CASE_VOTE_MS} size="m" />}
      </div>
      <div class={`cb-board-grid${count > 3 ? ' is-two-rows' : ''}${count > 6 ? ' is-dense' : ''}`}>
        {cv.cases.map((c: CaseBoardView) => (
          <div
            key={c.id}
            class={`cb-board-tile${isTally && c.topRank ? ' is-win' : ''}${isTally && !c.topRank ? ' is-archived' : ''}`}
          >
            <EvidenceMedia
              evidence={c.photos[0]}
              assets={assets}
              markAsset={c.markAsset}
              caption={c.headline}
              stamp={isTally && c.topRank ? `#${c.topRank}` : undefined}
              pin="pin"
            />
            {isTally && (
              <div class="cb-tile-credit">
                <span class="cb-tile-authors">
                  {c.marker && <PlayerChip lobby={lobby} id={c.marker} size={u(3.2)} />}
                  {c.writer && <PlayerChip lobby={lobby} id={c.writer} size={u(3.2)} />}
                </span>
                <span class="cb-vote-badge">{c.rankScore ?? 0}</span>
              </div>
            )}
          </div>
        ))}
      </div>
      {!isTally && <Done view={view} lobby={lobby} size={u(5.5)} />}
    </section>
  );
}

// ---------- Root exports ----------

function Player({ view, send, assets: _a, lobby }: PlayerProps<CbView, CbAction>) {
  useCbCues(view);
  const assets = useAssets(assetIds(view));

  const body = (() => {
    switch (view.phase) {
      case 'drop':
        return <ClueDropStep view={view} send={send} assets={assets} lobby={lobby} grand={false} />;
      case 'mark':
        return <MarkStep view={view} send={send} assets={assets} lobby={lobby} />;
      case 'headline':
        return <HeadlineStep view={view} send={send} assets={assets} lobby={lobby} />;
      case 'case-vote':
        return <CaseVotePhone view={view} send={send} assets={assets} lobby={lobby} />;
      case 'grand-photo':
        return <ClueDropStep view={view} send={send} assets={assets} lobby={lobby} grand />;
      case 'grand-write':
        return <GrandWriteStep view={view} send={send} assets={assets} lobby={lobby} />;
      case 'grand-vote':
        return <GrandVoteStep view={view} send={send} assets={assets} />;
      case 'finale':
      case 'done':
      default:
        return <FinaleView view={view} assets={assets} lobby={lobby} screen={false} />;
    }
  })();

  return <div class="cb-root g-fill">{body}</div>;
}

function Screen({ view, assets: _a, lobby }: ScreenProps<CbView>) {
  useCbCues(view);
  const assets = useAssets(assetIds(view));
  const active = view.players.length - view.gone.length;

  switch (view.phase) {
    case 'drop':
    case 'mark':
    case 'headline': {
      const title =
        view.phase === 'drop'
          ? 'Pin 1 clue on your phone'
          : view.phase === 'mark'
            ? 'Circle what links the two clues'
            : 'Write the headline connecting the clues';
      return (
        <section class="cb-screen cb-center-screen">
          {view.round > 0 && <RoundDots round={view.round} rounds={2} noun="Round" size={u(2.4)} />}
          <p class="g-title cb-screen-title">{title}</p>
          <Timer deadline={view.deadline} total={phaseTotalMs(view)} size="m" />
          <Done view={view} lobby={lobby} size={u(active > 10 ? 5.5 : 8)} />
        </section>
      );
    }
    case 'case-vote':
      return <ScreenCaseVote view={view} assets={assets} lobby={lobby} />;
    case 'grand-photo':
    case 'grand-write': {
      const title =
        view.phase === 'grand-photo'
          ? 'Upload a new photo behind all 3 conspiracies'
          : 'Write the Grand Story tying all 3 together';
      return (
        <section class="cb-screen cb-master-screen">
          <div class="cb-screen-top">
            <RoundDots round={2} rounds={2} noun="Round" size={u(2.2)} />
            <p class="g-title cb-screen-title">{title}</p>
            <Timer deadline={view.deadline} total={phaseTotalMs(view)} size="m" />
          </div>
          <GrandBoardWeb topCases={view.topCases} centerPhoto={null} assets={assets} />
          <Done view={view} lobby={lobby} size={u(5.5)} />
        </section>
      );
    }
    case 'grand-vote':
      return (
        <section class="cb-screen cb-master-vote-screen">
          <div class="cb-screen-top">
            <RoundDots round={2} rounds={2} noun="Round" size={u(2.2)} />
            <p class="g-title cb-screen-title">Vote 2: The Grand Conspiracy (Double Points)</p>
            <Timer deadline={view.deadline} total={GRAND_VOTE_MS} size="m" />
          </div>
          <div class="cb-master-split">
            <div class="cb-top-sidebar">
              {view.topCases.map((c, i) => (
                <div key={c.id} class="cb-side-case">
                  <span class="cb-rank-tag">#{i + 1}</span>
                  <p class="cb-side-headline">{c.headline}</p>
                </div>
              ))}
            </div>
            <RevealStage
              class={`cb-master-theories${(view.grand?.theories?.length ?? 0) > 4 ? ' is-many' : ''}${(view.grand?.theories?.length ?? 0) > 8 ? ' is-crowded' : ''}`}
              startAt={view.revealAt ?? undefined}
              interval={900}
              items={(view.grand?.theories ?? []).map((t) => (
                <div key={t.id} class="cb-grand-card">
                  <div class="cb-grand-card-photo">
                    <EvidencePhoto evidence={t.photo} assets={assets} />
                  </div>
                  <p class="cb-headline-text">{t.text}</p>
                </div>
              ))}
            />
          </div>
          <Done view={view} lobby={lobby} size={u(5.5)} />
        </section>
      );
    case 'finale':
    case 'done':
    default:
      return <FinaleView view={view} assets={assets} lobby={lobby} screen />;
  }
}

function Rules() {
  return (
    <RulesSheet
      story="Step softly into King Mustard's secret rumor chamber! Every royal scandal begins with one innocent snapshot and a spool of red yarn. Build wild conspiracies together, promote the top three leads, and reveal the mastermind tying them all into one Grand Conspiracy."
      how={[
        'Setup — Pin a Clue: Upload 1 photo or deal a House Card, then lock in.',
        'Round 1 — Build & Rank: Circle what links two clues with red marker, pass it down to write the conspiracy headline, then rank your top 3 conspiracies. Only the top 3 advance!',
        'Round 2 — The Grand Conspiracy: Upload a brand-new Mastermind photo (or deal a card), write the Grand Story tying all 3 surviving conspiracies to it, and vote once for the Canon Conspiracy.',
      ]}
      scoring={[
        'Round 1 (Ranked Vote): +150 for 1st, +100 for 2nd, and +50 for 3rd choice—awarded to both the marker and the writer.',
        'Round 2 (Grand Conspiracy): +200 double points for each vote your Grand Conspiracy wins.',
      ]}
      note="Uploaded photos stay strictly inside your room and vanish when it closes. Non-advancing Round 1 photos are cleared before Round 2 so you have fresh space for your Mastermind photo."
    />
  );
}

export default { Player, Screen, Rules } satisfies ClientGameModule;
