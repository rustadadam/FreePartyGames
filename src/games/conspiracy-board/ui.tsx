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
  ExpandableText,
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
  CbAction,
  CbView,
  EvidenceRef,
  FinalePin,
  LeakFileView,
  MarkBoardView,
} from './logic';
import { HOUSE_CARD_MAP, type CardShape } from './content';
import { exportBoardPng } from './exportBoard';
import { compressEvidencePhoto } from './photo';
import {
  LEAK_VOTE_MS,
  MARKER_COLOR,
  MARK_VOTE_MS,
  MASTER_FINALE_MS,
  MASTER_VOTE_MS,
  MAX_LEAK_CHARS,
  MAX_MARK_STROKES,
  MAX_MASTER_CHARS,
  MAX_OP_CHARS,
} from './rules';
import { play } from './sfx';
import './ui.css';

// ---------- Shared helpers ----------

function useCbCues(view: CbView) {
  useSfxCount(view.done.length);
  useSfxCue(`${view.phase}:${view.sub}:${view.leak?.fileIdx ?? 0}`, (key) => {
    if (key.startsWith('leak-reveal:vote:')) play('string');
    else if (key.startsWith('leak-reveal:tally:')) play('stamp');
    else if (key === 'mark-reveal:tally:0') play('stamp');
    else if (key.startsWith('master-finale:')) play('caseClosed');
  });
}

function assetIds(view: CbView): string[] {
  const ids = new Set<string>();
  const addRef = (r: EvidenceRef | null | undefined) => {
    if (r?.kind === 'upload') ids.add(r.assetId);
  };
  view.you?.slots?.forEach(addRef);
  view.you?.leakTask?.photos.forEach(addRef);
  addRef(view.you?.markTask?.photo);
  addRef(view.you?.nameTask?.photo);
  if (view.you?.nameTask?.markAsset) ids.add(view.you.nameTask.markAsset);
  view.leak?.photos.forEach(addRef);
  view.markReveal?.boards.forEach((b) => {
    addRef(b.photo);
    if (b.markAsset) ids.add(b.markAsset);
  });
  if (view.master) {
    addRef(view.master.photo);
    view.master.pins.forEach((p) => {
      if (p.kind === 'leak') p.photos.forEach(addRef);
      else {
        addRef(p.photo);
        if (p.markAsset) ids.add(p.markAsset);
      }
    });
  }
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
  if (view.phase === 'drop') return view.dropMs;
  if (view.phase === 'leak-write' || view.phase === 'mark-name' || view.phase === 'master-write') return view.writeMs;
  if (view.phase === 'mark-draw') return view.markMs;
  if (view.phase === 'leak-reveal') return LEAK_VOTE_MS;
  if (view.phase === 'mark-reveal') return MARK_VOTE_MS;
  if (view.phase === 'master-vote') return MASTER_VOTE_MS;
  return MASTER_FINALE_MS;
}

// ---------- Phone steps (one job per screen) ----------

function DropStep({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const slots = view.you?.slots ?? [null, null];
  const locked = !!view.you?.locked;
  const bothReady = Boolean(slots[0] && slots[1]);
  const [busySlot, setBusySlot] = useState<0 | 1 | null>(null);
  const [error, setError] = useState<string | null>(null);
  const file0Ref = useRef<HTMLInputElement>(null);
  const file1Ref = useRef<HTMLInputElement>(null);

  const handleFile = async (slot: 0 | 1, file: File | undefined) => {
    if (!file || locked) return;
    setError(null);
    setBusySlot(slot);
    try {
      const dataUrl = await compressEvidencePhoto(file);
      play('shutter');
      send({ type: 'upload', round: 0, slot, dataUrl });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not use that photo.');
    } finally {
      setBusySlot(null);
    }
  };

  const renderSlot = (slot: 0 | 1, title: string, inputRef: { current: HTMLInputElement | null }) => {
    const item = slots[slot];
    const busy = busySlot === slot;
    return (
      <div class="cb-slot">
        {item ? (
          <EvidenceMedia evidence={item} assets={assets} pin={slot === 0 ? 'pin' : 'tape'} tilt={slot === 0 ? -1.5 : 1.5} />
        ) : (
          <div class="cb-slot-empty">
            <span>{busy ? 'Shrinking…' : title}</span>
          </div>
        )}
        {!locked && (
          <div class="cb-slot-actions">
            <input
              ref={inputRef}
              type="file"
              accept="image/*"
              class="cb-file-input"
              aria-label={`Upload photo for ${title}`}
              onChange={(e) => {
                const inp = e.currentTarget as HTMLInputElement;
                void handleFile(slot, inp.files?.[0]);
                inp.value = '';
              }}
            />
            <button
              type="button"
              class="btn btn-s cb-slot-btn"
              aria-label={`Upload photo for ${title}`}
              title="Upload photo"
              disabled={busy}
              onClick={() => inputRef.current?.click()}
            >
              <Upload aria-hidden="true" size={20} />
            </button>
            <button
              type="button"
              class="btn btn-s cb-slot-btn"
              aria-label={`Deal House Card for ${title}`}
              title="Deal House Card"
              disabled={busy}
              onClick={() => {
                play('pin');
                send({ type: 'house', round: 0, slot });
              }}
            >
              <Shuffle aria-hidden="true" size={20} />
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <section class="cb-page cb-drop">
      <div class="cb-head">
        <span class="eyebrow">Evidence drop</span>
        <Timer deadline={view.deadline} total={view.dropMs} />
      </div>
      <p class="cb-instruct">Pin 2 clues.</p>
      {error && <p class="cb-err">{error}</p>}
      <div class="cb-drop-grid">
        {renderSlot(0, 'Clue 1', file0Ref)}
        {renderSlot(1, 'Clue 2', file1Ref)}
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
            disabled={!bothReady || busySlot !== null}
            onClick={() => {
              play('pin');
              send({ type: 'lockDrop', round: 0 });
            }}
          >
            <Lock aria-hidden="true" size={20} />
            <span>Lock In Evidence</span>
          </button>
        )}
      </div>
    </section>
  );
}

function LeakWriteStep({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const [text, setText] = useState('');
  const sent = !!view.you?.submitted;
  const task = view.you?.leakTask;
  const clean = text.trim();
  useDraft(clean, (t) => send({ type: 'draft', round: 1, phase: 'leak-write', text: t }), {
    deadline: view.deadline,
    enabled: !sent && !!task,
  });

  return (
    <section class="cb-page cb-leak-write">
      <div class="cb-head">
        <RoundDots round={1} rounds={3} noun="Round" />
        <Timer deadline={view.deadline} total={view.writeMs} />
      </div>
      <p class="cb-instruct">Spin a tabloid headline linking these two clues.</p>
      {task && (
        <div class="cb-pair">
          <EvidenceMedia evidence={task.photos[0]} assets={assets} pin="pin" tilt={-2} />
          <RedStringBridge />
          <EvidenceMedia evidence={task.photos[1]} assets={assets} pin="tape" tilt={2} />
        </div>
      )}
      <div class="cb-field">
        <textarea
          class="input cb-textarea"
          maxLength={MAX_LEAK_CHARS}
          placeholder="Headline..."
          aria-label="Tabloid headline"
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
              if (task && clean) send({ type: 'leakWrite', round: 1, file: task.fileIdx, text: clean });
            }}
          >
            Pin Headline
          </button>
        )}
      </div>
    </section>
  );
}

function LeakRevealPhone({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const leak = view.leak!;
  const eligible = !!view.you?.leakEligible;
  const vote = view.you?.leakVote ?? null;
  const ownId = view.you?.ownHeadlineId;

  if (view.sub === 'tally') {
    if (lobby.screenConnected) {
      return (
        <section class="cb-page cb-center-body">
          <LookUp lobby={lobby} words="Watch the results" />
          <PointsNote lines={view.you?.earned ?? []} />
        </section>
      );
    }
    return (
      <section class="cb-page">
        <div class="cb-head">
          <RoundDots round={leak.fileIdx + 1} rounds={leak.totalFiles} noun="File" />
          <span class="eyebrow">Results</span>
        </div>
        <div class="cb-pair is-compact">
          <EvidenceMedia evidence={leak.photos[0]} assets={assets} pin="pin" tilt={-2} />
          <RedStringBridge />
          <EvidenceMedia evidence={leak.photos[1]} assets={assets} pin="tape" tilt={2} />
        </div>
        <ul class="cb-tally-list">
          {leak.headlines.map((h) => {
            const isWin = leak.winningId === h.id;
            return (
              <li key={h.id} class={`cb-tally-card${isWin ? ' is-win' : ''}`}>
                <p class="cb-tally-headline">{h.text}</p>
                <div class="g-spread">
                  {h.by && <PlayerChip lobby={lobby} id={h.by} size="28px" />}
                  <span class="cb-vote-badge">{h.votes ?? 0}</span>
                </div>
              </li>
            );
          })}
        </ul>
        <PointsNote lines={view.you?.earned ?? []} />
      </section>
    );
  }

  if (!eligible) {
    if (lobby.screenConnected) {
      return (
        <section class="cb-page cb-center-body">
          <LookUp lobby={lobby} words="Your case is up" />
        </section>
      );
    }
    return (
      <section class="cb-page">
        <div class="cb-head">
          <RoundDots round={leak.fileIdx + 1} rounds={leak.totalFiles} noun="File" />
          <Timer deadline={view.deadline} total={LEAK_VOTE_MS} />
        </div>
        <p class="cb-instruct">Your headline is on trial…</p>
        <div class="cb-pair is-compact">
          <EvidenceMedia evidence={leak.photos[0]} assets={assets} pin="pin" tilt={-2} />
          <RedStringBridge />
          <EvidenceMedia evidence={leak.photos[1]} assets={assets} pin="tape" tilt={2} />
        </div>
        <ul class="cb-tally-list">
          {leak.headlines.map((h) => (
            <li key={h.id} class="cb-tally-card">
              <p class="cb-tally-headline">{h.text}</p>
            </li>
          ))}
        </ul>
        <Done view={view} lobby={lobby} size="32px" />
      </section>
    );
  }

  const options = leak.headlines.map((h) => {
    const isOwn = ownId === h.id;
    return {
      id: h.id,
      label: (
        <span class="cb-opt">
          <span>{h.text}</span>
          {isOwn && <Lock size={18} class="cb-own-lock" aria-label="Yours" />}
        </span>
      ),
      disabled: isOwn,
    };
  });

  return (
    <section class="cb-page">
      <div class="cb-head">
        <RoundDots round={leak.fileIdx + 1} rounds={leak.totalFiles} noun="File" />
        <Timer deadline={view.deadline} total={LEAK_VOTE_MS} />
      </div>
      <p class="cb-instruct">Vote for the wildest tabloid headline.</p>
      {!lobby.screenConnected && (
        <div class="cb-pair is-compact">
          <EvidenceMedia evidence={leak.photos[0]} assets={assets} pin="pin" tilt={-2} />
          <RedStringBridge />
          <EvidenceMedia evidence={leak.photos[1]} assets={assets} pin="tape" tilt={2} />
        </div>
      )}
      <Vote
        options={options}
        value={vote}
        onVote={(choice) => send({ type: 'leakVote', round: 1, file: leak.fileIdx, choice })}
        label="Pick headline"
      />
    </section>
  );
}

function MarkDrawStep({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const sentRef = useRef(false);
  const latest = useRef(strokes);
  latest.current = strokes;
  const sent = !!view.you?.submitted || sentRef.current;
  const task = view.you?.markTask;

  const submit = () => {
    if (sentRef.current || view.you?.submitted) return;
    sentRef.current = true;
    send({ type: 'markDraw', round: 2, strokes: latest.current });
  };

  useDraft(strokes, (st) => send({ type: 'draft', round: 2, phase: 'mark-draw', strokes: st }), {
    deadline: view.deadline,
    enabled: !sent,
  });

  const left = Math.max(0, MAX_MARK_STROKES - strokes.length);

  return (
    <section class={`cb-page cb-mark-draw${sent ? ' is-sent' : ''}`}>
      <div class="cb-head">
        <RoundDots round={2} rounds={3} noun="Round" />
        <span class="cb-stroke-dots" role="img" aria-label={`${left} of ${MAX_MARK_STROKES} strokes left`}>
          {Array.from({ length: MAX_MARK_STROKES }, (_, i) => (
            <span key={i} class={`cb-stroke-dot${i < left ? ' is-on' : ''}`} />
          ))}
        </span>
        <Timer deadline={view.deadline} total={view.markMs} onExpire={submit} />
      </div>
      <p class="cb-instruct">Mark the photo.</p>
      {task && <ExpandableText text={task.report} class="cb-report" label="official report" />}
      <div class="cb-draw-stage">
        {task && (
          <div class="cb-draw-underlay" aria-hidden="true">
            <EvidencePhoto evidence={task.photo} assets={assets} />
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

function MarkNameStep({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const [text, setText] = useState('');
  const sent = !!view.you?.submitted;
  const task = view.you?.nameTask;
  const clean = text.trim();

  useDraft(clean, (t) => send({ type: 'draft', round: 2, phase: 'mark-name', text: t }), {
    deadline: view.deadline,
    enabled: !sent,
  });

  return (
    <section class="cb-page cb-mark-name">
      <div class="cb-head">
        <RoundDots round={2} rounds={3} noun="Round" />
        <Timer deadline={view.deadline} total={view.writeMs} />
      </div>
      <p class="cb-instruct">Stamp an Operation Name on this doctored photo.</p>
      {task && (
        <div class="cb-name-preview">
          <EvidenceMedia
            evidence={task.photo}
            assets={assets}
            markAsset={task.markAsset}
            caption={task.report}
            pin="pin"
            tilt={-1}
          />
        </div>
      )}
      <div class="cb-field-single">
        <input
          type="text"
          class="input cb-stamp-input"
          maxLength={MAX_OP_CHARS}
          placeholder="Operation..."
          aria-label="Operation Name"
          value={text}
          disabled={sent}
          onInput={(e) => setText((e.target as HTMLInputElement).value)}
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
            onClick={() => {
              if (clean) {
                play('stamp');
                send({ type: 'markName', round: 2, text: clean });
              }
            }}
          >
            Stamp Operation
          </button>
        )}
      </div>
    </section>
  );
}

function useMarkShowIndex(view: CbView): number {
  const now = useServerNow(200);
  const mr = view.markReveal;
  if (!mr || view.revealAt === null) return 0;
  const elapsed = now - view.revealAt;
  if (elapsed < 0) return -1;
  return Math.min(mr.boards.length - 1, Math.floor(elapsed / mr.showMs));
}

function MarkRevealPhone({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const mr = view.markReveal!;
  const showIdx = useMarkShowIndex(view);

  if (view.sub === 'show') {
    if (lobby.screenConnected) {
      return (
        <section class="cb-page cb-center-body">
          <LookUp lobby={lobby} words="Inspect the evidence" />
        </section>
      );
    }
    const board = showIdx >= 0 ? mr.boards[showIdx] : mr.boards[0];
    return (
      <section class="cb-page">
        <div class="cb-head">
          <RoundDots round={Math.max(1, showIdx + 1)} rounds={mr.boards.length} noun="Board" />
          <span class="eyebrow">Evidence Review</span>
        </div>
        {board && (
          <div class="cb-show-single">
            <EvidenceMedia
              key={board.id}
              evidence={board.photo}
              assets={assets}
              markAsset={board.markAsset}
              animateStrokes={1200}
              stamp={board.opName}
              caption={board.report}
              pin="pin"
            />
          </div>
        )}
      </section>
    );
  }

  if (view.sub === 'tally') {
    if (lobby.screenConnected) {
      return (
        <section class="cb-page cb-center-body">
          <LookUp lobby={lobby} words="Watch the results" />
          <PointsNote lines={view.you?.earned ?? []} />
        </section>
      );
    }
    const sorted = [...mr.boards].sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0));
    return (
      <section class="cb-page">
        <div class="cb-head">
          <RoundDots round={2} rounds={3} noun="Round" />
          <span class="eyebrow">Most Unhinged</span>
        </div>
        <ul class="cb-tally-list">
          {sorted.map((b) => (
            <li key={b.id} class="cb-tally-card">
              <div class="cb-tally-board-row">
                <EvidenceMedia evidence={b.photo} assets={assets} markAsset={b.markAsset} stamp={b.opName} pin="pin" />
                <div class="cb-tally-meta">
                  <span class="cb-vote-badge">{b.votes ?? 0}</span>
                  {b.drawer && <PlayerChip lobby={lobby} id={b.drawer} size="24px" />}
                  {b.namer && <PlayerChip lobby={lobby} id={b.namer} size="24px" />}
                </div>
              </div>
            </li>
          ))}
        </ul>
        <PointsNote lines={view.you?.earned ?? []} />
      </section>
    );
  }

  const banned = new Set(view.you?.bannedBoardIds ?? []);
  const options = mr.boards.map((b) => {
    const isBanned = banned.has(b.id);
    return {
      id: b.id,
      disabled: isBanned,
      media: <EvidenceMedia evidence={b.photo} assets={assets} markAsset={b.markAsset} stamp={b.opName} pin="pin" />,
      label: (
        <span class="cb-opt">
          <span>{b.opName}</span>
          {isBanned && <Lock size={18} class="cb-own-lock" aria-label="Yours" />}
        </span>
      ),
    };
  });

  return (
    <section class="cb-page">
      <div class="cb-head">
        <RoundDots round={2} rounds={3} noun="Round" />
        <Timer deadline={view.deadline} total={MARK_VOTE_MS} />
      </div>
      <p class="cb-instruct">Vote for the most unhinged evidence.</p>
      <Vote
        layout="grid"
        options={options}
        value={view.you?.markVote}
        onVote={(board) => send({ type: 'markVote', round: 2, board })}
        label="Most unhinged evidence"
      />
    </section>
  );
}

function MasterWriteStep({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const [text, setText] = useState('');
  const sent = !!view.you?.submitted;
  const clean = text.trim();
  const master = view.master!;

  useDraft(clean, (t) => send({ type: 'draft', round: 3, phase: 'master-write', text: t }), {
    deadline: view.deadline,
    enabled: !sent,
  });

  return (
    <section class="cb-page cb-master-write">
      <div class="cb-head">
        <RoundDots round={3} rounds={3} noun="Round" />
        <Timer deadline={view.deadline} total={view.writeMs} />
      </div>
      <p class="cb-instruct">
        {lobby.screenConnected ? 'Tie the TV clues to this mastermind.' : 'Tie all clues to this mastermind.'}
      </p>
      <div class="cb-master-preview">
        <EvidenceMedia evidence={master.photo} assets={assets} caption="THE MASTERMIND" pin="pin" />
      </div>
      {!lobby.screenConnected && master.pins.length > 0 && (
        <div class="cb-pin-strip">
          {master.pins.map((p) => (
            <span key={p.id} class="cb-pin-pill">
              {p.kind === 'leak' ? p.headline : p.opName}
            </span>
          ))}
        </div>
      )}
      <div class="cb-field">
        <textarea
          class="input cb-textarea"
          maxLength={MAX_MASTER_CHARS}
          placeholder="Theory..."
          aria-label="Closing conspiracy theory"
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
            onClick={() => clean && send({ type: 'masterWrite', round: 3, text: clean })}
          >
            Submit Theory
          </button>
        )}
      </div>
    </section>
  );
}

function MasterVoteStep({ view, send }: { view: CbView; send(a: CbAction): void }) {
  const theories = view.master?.theories ?? [];
  const ownId = view.you?.ownTheoryId;
  const options = theories.map((t) => {
    const own = t.id === ownId;
    return {
      id: t.id,
      disabled: own,
      label: (
        <span class="cb-opt">
          <span>{t.text}</span>
          {own && <Lock size={18} class="cb-own-lock" aria-label="Yours" />}
        </span>
      ),
    };
  });
  return (
    <section class="cb-page">
      <div class="cb-head">
        <RoundDots round={3} rounds={3} noun="Round" />
        <Timer deadline={view.deadline} total={MASTER_VOTE_MS} />
      </div>
      <p class="cb-instruct">Pick the Canon Conspiracy (Double Points).</p>
      <Vote
        options={options}
        value={view.you?.masterVote}
        onVote={(theory) => send({ type: 'masterVote', round: 3, theory })}
        label="Canon conspiracy"
      />
    </section>
  );
}

function MasterFinaleView({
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
  const master = view.master!;
  const theories = master.theories ?? [];
  const canon = theories.find((t) => t.id === master.canonId) ?? theories[0];
  const authorName = canon?.by ? (playerOf(lobby, canon.by)?.name ?? 'Royal Court') : 'Royal Court';
  const [saving, setSaving] = useState(false);

  const onSavePng = async () => {
    if (saving || !canon) return;
    setSaving(true);
    try {
      await exportBoardPng({
        masterPhoto: master.photo,
        pins: master.pins,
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
          <span class="eyebrow">Canon Conspiracy</span>
          <Timer deadline={view.deadline} total={MASTER_FINALE_MS} quiet />
        </div>
        <MastermindBoard master={master} assets={assets} stamp="CASE CLOSED" />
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
        <span class="eyebrow">Canon Conspiracy</span>
        <Timer deadline={view.deadline} total={MASTER_FINALE_MS} quiet />
      </div>
      {lobby.screenConnected ? (
        <div class="cb-finale-lookup">
          <LookUp lobby={lobby} words="Case closed" />
        </div>
      ) : (
        <div class="cb-canon-card">
          <span class="cb-stamp is-static">CASE CLOSED</span>
          <EvidenceMedia evidence={master.photo} assets={assets} pin="pin" />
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
        <button type="button" class="btn btn-primary btn-block" disabled={saving} onClick={() => void onSavePng()}>
          <Download aria-hidden="true" size={20} />
          <span>{saving ? 'Rendering…' : 'Save Board PNG'}</span>
        </button>
      </div>
    </section>
  );
}

// ---------- TV Corkboard layouts ----------

function MastermindBoard({
  master,
  assets,
  stamp,
}: {
  master: NonNullable<CbView['master']>;
  assets: AssetMap;
  stamp?: string;
}) {
  const pins = master.pins;
  // Center is (50, 50) in a 100x100 SVG overlay; pins sit in the 4 corners around it.
  const targets = [
    { x: 18, y: 24 },
    { x: 82, y: 24 },
    { x: 18, y: 76 },
    { x: 82, y: 76 },
  ];
  return (
    <div class="cb-web-board">
      <svg class="cb-web-strings" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        {pins.map((p, i) => {
          const t = targets[i];
          if (!t) return null;
          return <line key={p.id} x1={50} y1={50} x2={t.x} y2={t.y} stroke="var(--cb-string)" stroke-width="0.65" />;
        })}
      </svg>
      {pins.map((p, i) => (
        <div key={p.id} class={`cb-web-pin pos-${i}`}>
          {p.kind === 'leak' ? (
            <EvidenceMedia evidence={p.photos[0]} assets={assets} caption={p.headline} pin="tape" tilt={i % 2 === 0 ? -4 : 4} />
          ) : (
            <EvidenceMedia evidence={p.photo} assets={assets} markAsset={p.markAsset} stamp={p.opName} pin="pin" tilt={i % 2 === 0 ? 4 : -4} />
          )}
        </div>
      ))}
      <div class="cb-web-center">
        <EvidenceMedia evidence={master.photo} assets={assets} caption="THE MASTERMIND" stamp={stamp} pin="pin" />
      </div>
    </div>
  );
}

function ScreenLeakReveal({ view, assets, lobby }: { view: CbView; assets: AssetMap; lobby: Lobby }) {
  const leak = view.leak!;
  const isTally = view.sub === 'tally';
  return (
    <section class="cb-screen cb-leak-screen">
      <div class="cb-screen-top">
        <RoundDots round={leak.fileIdx + 1} rounds={leak.totalFiles} noun="File" size={u(2.2)} />
        <p class="g-title cb-screen-title">{isTally ? 'Case File Results' : 'Case File Open'}</p>
        {!isTally && <Timer deadline={view.deadline} total={LEAK_VOTE_MS} size="m" />}
      </div>
      <div class="cb-screen-split">
        <div class="cb-screen-pair">
          <EvidenceMedia evidence={leak.photos[0]} assets={assets} pin="pin" tilt={-3} />
          <RedStringBridge />
          <EvidenceMedia evidence={leak.photos[1]} assets={assets} pin="tape" tilt={3} />
        </div>
        <div class="cb-screen-headlines">
          <RevealStage
            key={`${leak.fileIdx}-${view.sub}`}
            startAt={isTally ? undefined : (view.revealAt ?? undefined)}
            interval={isTally ? undefined : 900}
            items={leak.headlines.map((h) => {
              const win = leak.winningId === h.id;
              return (
                <div key={h.id} class={`cb-headline-card${win ? ' is-win' : ''}`}>
                  <p class="cb-headline-text">{h.text}</p>
                  {isTally && (
                    <div class="cb-headline-meta">
                      {h.by && <PlayerChip lobby={lobby} id={h.by} size={u(4)} />}
                      {(h.voters ?? []).length > 0 ? (
                        <span class="cb-voter-dots">
                          {(h.voters ?? []).map((vid) => {
                            const vp = playerOf(lobby, vid);
                            return <Avatar key={vid} name={vp?.name ?? '?'} color={vp?.color ?? '#9aa5b1'} size={u(3.6)} />;
                          })}
                        </span>
                      ) : (
                        <span class="cb-vote-badge">0</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          />
        </div>
      </div>
      {!isTally && <Done view={view} lobby={lobby} size={u(6)} />}
    </section>
  );
}

function ScreenMarkReveal({ view, assets, lobby }: { view: CbView; assets: AssetMap; lobby: Lobby }) {
  const mr = view.markReveal!;
  const showIdx = useMarkShowIndex(view);
  useSfxCue(view.sub === 'show' ? showIdx : -1, (idx) => idx >= 0 && play('stamp', { delay: 1100 }));

  if (view.sub === 'show') {
    const b = mr.boards[Math.max(0, showIdx)];
    return (
      <section class="cb-screen cb-mark-show-screen">
        <div class="cb-screen-top">
          <RoundDots round={Math.max(1, showIdx + 1)} rounds={mr.boards.length} noun="Board" size={u(2.2)} />
          <p class="g-title cb-screen-title">Doctored Evidence</p>
          <Timer deadline={view.deadline} total={mr.boards.length * mr.showMs} size="m" quiet />
        </div>
        {b && (
          <div class="cb-show-hero" key={b.id}>
            <EvidenceMedia
              evidence={b.photo}
              assets={assets}
              markAsset={b.markAsset}
              animateStrokes={1200}
              stamp={b.opName}
              caption={b.report}
              pin="pin"
            />
          </div>
        )}
      </section>
    );
  }

  const isTally = view.sub === 'tally';
  const list = isTally ? [...mr.boards].sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0)) : mr.boards;
  return (
    <section class="cb-screen cb-mark-grid-screen">
      <div class="cb-screen-top">
        <RoundDots round={2} rounds={3} noun="Round" size={u(2.2)} />
        <p class="g-title cb-screen-title">{isTally ? 'Evidence Tally' : 'Vote: Most Unhinged Evidence'}</p>
        {!isTally && <Timer deadline={view.deadline} total={MARK_VOTE_MS} size="m" />}
      </div>
      <div class={`cb-board-grid${list.length > 3 ? ' is-two-rows' : ''}`}>
        {list.map((b: MarkBoardView, i) => (
          <div key={b.id} class={`cb-board-tile${isTally && i === 0 && (b.votes ?? 0) > 0 ? ' is-win' : ''}`}>
            <EvidenceMedia evidence={b.photo} assets={assets} markAsset={b.markAsset} stamp={b.opName} pin="pin" />
            {isTally && (
              <div class="cb-tile-credit">
                <span class="cb-tile-authors">
                  {b.drawer && <PlayerChip lobby={lobby} id={b.drawer} size={u(3.4)} />}
                  {b.namer && <PlayerChip lobby={lobby} id={b.namer} size={u(3.4)} />}
                </span>
                <span class="cb-vote-badge">{b.votes ?? 0}</span>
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
        return <DropStep view={view} send={send} assets={assets} lobby={lobby} />;
      case 'leak-write':
        return <LeakWriteStep view={view} send={send} assets={assets} lobby={lobby} />;
      case 'leak-reveal':
        return <LeakRevealPhone view={view} send={send} assets={assets} lobby={lobby} />;
      case 'mark-draw':
        return <MarkDrawStep view={view} send={send} assets={assets} lobby={lobby} />;
      case 'mark-name':
        return <MarkNameStep view={view} send={send} assets={assets} lobby={lobby} />;
      case 'mark-reveal':
        return <MarkRevealPhone view={view} send={send} assets={assets} lobby={lobby} />;
      case 'master-write':
        return <MasterWriteStep view={view} send={send} assets={assets} lobby={lobby} />;
      case 'master-vote':
        return <MasterVoteStep view={view} send={send} />;
      case 'master-finale':
      case 'done':
      default:
        return <MasterFinaleView view={view} assets={assets} lobby={lobby} screen={false} />;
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
    case 'leak-write':
    case 'mark-draw':
    case 'mark-name': {
      const title =
        view.phase === 'drop'
          ? 'Pin 2 clues on your phone'
          : view.phase === 'leak-write'
            ? 'Spin a tabloid headline'
            : view.phase === 'mark-draw'
              ? 'Mark up the evidence photo'
              : 'Stamp an Operation Name';
      return (
        <section class="cb-screen cb-center-screen">
          {view.round > 0 && <RoundDots round={view.round} rounds={3} noun="Round" size={u(2.4)} />}
          <p class="g-title cb-screen-title">{title}</p>
          <Timer deadline={view.deadline} total={phaseTotalMs(view)} size="m" />
          <Done view={view} lobby={lobby} size={u(active > 10 ? 5.5 : 8)} />
        </section>
      );
    }
    case 'leak-reveal':
      return <ScreenLeakReveal view={view} assets={assets} lobby={lobby} />;
    case 'mark-reveal':
      return <ScreenMarkReveal view={view} assets={assets} lobby={lobby} />;
    case 'master-write':
      return (
        <section class="cb-screen cb-master-screen">
          <div class="cb-screen-top">
            <RoundDots round={3} rounds={3} noun="Round" size={u(2.2)} />
            <p class="g-title cb-screen-title">Who is behind it all? Write your closing theory</p>
            <Timer deadline={view.deadline} total={view.writeMs} size="m" />
          </div>
          {view.master && <MastermindBoard master={view.master} assets={assets} />}
          <Done view={view} lobby={lobby} size={u(5.5)} />
        </section>
      );
    case 'master-vote':
      return (
        <section class="cb-screen cb-master-vote-screen">
          <div class="cb-screen-top">
            <RoundDots round={3} rounds={3} noun="Round" size={u(2.2)} />
            <p class="g-title cb-screen-title">Vote for the Canon Conspiracy (Double Points)</p>
            <Timer deadline={view.deadline} total={MASTER_VOTE_MS} size="m" />
          </div>
          <div class="cb-master-split">
            {view.master && <MastermindBoard master={view.master} assets={assets} />}
            <RevealStage
              class={`cb-master-theories${(view.master?.theories?.length ?? 0) > 4 ? ' is-many' : ''}${(view.master?.theories?.length ?? 0) > 8 ? ' is-crowded' : ''}`}
              startAt={view.revealAt ?? undefined}
              interval={900}
              items={(view.master?.theories ?? []).map((t) => (
                <div key={t.id} class="cb-headline-card">
                  <p class="cb-headline-text">{t.text}</p>
                </div>
              ))}
            />
          </div>
          <Done view={view} lobby={lobby} size={u(5.5)} />
        </section>
      );
    case 'master-finale':
    case 'done':
    default:
      return <MasterFinaleView view={view} assets={assets} lobby={lobby} screen />;
  }
}

function Rules() {
  return (
    <RulesSheet
      story="Step softly into King Mustard's secret rumor chamber! Every royal scandal starts with two innocent snapshots and a ball of red yarn. Pin your clues to the corkboard, mark up the evidence, and convince the court that your wild conspiracy is the absolute truth."
      how={[
        'Evidence Drop: Upload 2 photos or deal House Evidence Cards for your Suspect and Object slots, then lock in.',
        'Round 1 — The Leak: Two clues are pinned together with red string. Write a competing tabloid headline, then vote on each Case File.',
        'Round 2 — Doctor & Stamp: Draw up to 3 red marker strokes on a fresh photo, then pass it down the table to stamp an Operation Name and vote.',
        'Round 3 — The Mastermind: Connect the top clues to one final photo, write your closing theory, and vote for the Canon Conspiracy.',
      ]}
      scoring={[
        'Round 1 (The Leak): +100 points for each vote your headline wins.',
        'Round 2 (Doctor & Stamp): +100 points each for the artist and the namer per vote.',
        'Round 3 (Canon Finale): +200 double points for each vote your closing theory wins.',
      ]}
      note="Uploaded photos stay strictly inside your room and vanish as soon as the room closes. Tap the shuffle button anytime to deal a House Card."
    />
  );
}

export default { Player, Screen, Rules } satisfies ClientGameModule;
