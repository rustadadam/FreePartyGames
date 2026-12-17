// Conspiracy Board UI. Motif: pinned Polaroids on toasted cork connected by crimson string,
// red-marker circles/arrows over evidence, and tilted crimson Operation Stamps.
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  Check,
  Download,
  Lock,
  Plus,
  Shuffle,
  Upload,
} from 'lucide-preact';
import {
  DoneWall,
  LookUp,
  PlayerChip,
  PointsNote,
  RoundDots,
  RulesSheet,
  Timer,
  playerOf,
  u,
  useAssets,
  useDraft,
  useServerNow,
  useSfxCount,
  useSfxCue,
  type Stroke,
} from '../../client/kit';
import type { AssetMap, ClientGameModule, PlayerProps, ScreenProps } from '../../client/gameModule';
import type { Lobby } from '../../shared/types';
import {
  CaseBoardStage,
  ConnectBoardEditor,
  EvidenceMedia,
  EvidencePhoto,
  ZoomMarkBoard,
  type LiveClue,
} from './board';
import type {
  CaseBoardView,
  CbAction,
  CbView,
  EvidenceRef,
  PlacedClue,
} from './logic';
import { exportBoardPng } from './exportBoard';
import { compressEvidencePhoto } from './photo';
import {
  CASE_VOTE_MS,
  DEFAULT_CLUE_SPOTS,
  FINALE_MS,
  GRAND_VOTE_MS,
  MAX_LABEL_CHARS,
  MAX_STORY_CHARS,
  SUSPECT_NODE,
  type BoardEdge,
  isConnectedToSuspect,
  normalizeEdge,
} from './rules';
import { play } from './sfx';
import './ui.css';

// ---------- Shared helpers ----------

function useCbCues(view: CbView) {
  useSfxCount(view.done.length);
  useSfxCue(`${view.phase}:${view.sub ?? ''}`, (key) => {
    if (key === 'case-vote:show' || key === 'grand-vote:show') play('string');
    else if (key === 'case-vote:tally') play('stamp');
    else if (key === 'finale:') play('caseClosed');
  });
}

function assetIds(view: CbView): string[] {
  const ids = new Set<string>();
  const addRef = (r: EvidenceRef | null | undefined) => {
    if (r?.kind === 'upload') ids.add(r.assetId);
  };
  addRef(view.you?.clue);
  const addTask = (t: { lead: { photo: EvidenceRef }; hand: Array<{ photo: EvidenceRef }>; markAsset?: string | null } | null | undefined) => {
    if (!t) return;
    addRef(t.lead.photo);
    t.hand.forEach((h) => addRef(h.photo));
    if (t.markAsset) ids.add(t.markAsset);
  };
  addTask(view.you?.connectTask);
  addTask(view.you?.markTask);
  addTask(view.you?.writeTask);

  const addBoard = (c: CaseBoardView) => {
    addRef(c.lead.photo);
    c.hand.forEach((h) => addRef(h.photo));
    if (c.markAsset) ids.add(c.markAsset);
  };
  view.caseVote?.cases.forEach(addBoard);
  view.topCases.forEach(addBoard);
  view.grand?.theories?.forEach((t) => addRef(t.photo));
  return [...ids];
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
  if (view.phase === 'drop-person' || view.phase === 'drop-item' || view.phase === 'grand-photo') return view.dropMs;
  if (view.phase === 'connect') return view.connectMs;
  if (view.phase === 'mark') return view.markMs;
  if (view.phase === 'write' || view.phase === 'grand-write') return view.writeMs;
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
          <span class="cb-top-text">{c.story}</span>
        </div>
      ))}
    </div>
  );
}

function useShowIndex(revealAt: number | null, stepMs: number, count: number): number {
  const now = useServerNow(200);
  if (revealAt === null || count <= 0) return 0;
  const elapsed = now - revealAt;
  if (elapsed < 0) return -1;
  return Math.min(count - 1, Math.floor(elapsed / stepMs));
}

// ---------- Phone steps ----------

function ClueDropStep({
  view,
  send,
  assets,
  lobby,
  step,
}: {
  view: CbView;
  send(a: CbAction): void;
  assets: AssetMap;
  lobby: Lobby;
  step: 'person' | 'item' | 'grand';
}) {
  const clue = view.you?.clue ?? null;
  const locked = !!view.you?.locked;
  const roundNum = step === 'grand' ? 2 : 0;
  const [label, setLabel] = useState('');
  const [touchedLabel, setTouchedLabel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setLabel('');
    setTouchedLabel(false);
    setError(null);
  }, [step]);

  useEffect(() => {
    if (!touchedLabel && view.you?.suggestedLabel) {
      setLabel(view.you.suggestedLabel);
    }
  }, [view.you?.suggestedLabel, touchedLabel]);

  const handleFile = async (file: File | undefined) => {
    if (!file || locked) return;
    setError(null);
    setBusy(true);
    try {
      const dataUrl = await compressEvidencePhoto(file);
      play('shutter');
      if (!touchedLabel) setLabel('');
      send({ type: 'upload', round: roundNum, step, dataUrl });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not use that photo.');
    } finally {
      setBusy(false);
    }
  };

  const isGrand = step === 'grand';
  const instruct =
    step === 'person'
      ? 'Upload a suspect photo or shuffle one, then name them.'
      : step === 'item'
        ? 'Upload a clue photo or shuffle one, then title it.'
        : 'Upload a new Mastermind photo (or shuffle one) behind all 3.';

  const placeholder = step === 'person' ? 'Suspect name…' : 'Clue title…';
  const lockLabel = step === 'person' ? 'Lock In Suspect' : step === 'item' ? 'Lock In Clue' : 'Pin Mastermind';

  return (
    <section class={`cb-page cb-drop${isGrand ? ' is-grand' : ''}`}>
      <div class="cb-head">
        {isGrand ? (
          <RoundDots round={2} rounds={2} noun="Round" />
        ) : (
          <span class="eyebrow">{step === 'person' ? 'Step 1 · Suspect' : 'Step 2 · Clue'}</span>
        )}
        <Timer deadline={view.deadline} total={view.dropMs} />
      </div>
      <p class="cb-instruct">{instruct}</p>
      {isGrand && !lobby.screenConnected && <TopCaseStrip topCases={view.topCases} />}
      {error && <p class="cb-err">{error}</p>}
      <div class="cb-single-slot">
        {clue ? (
          <EvidenceMedia
            evidence={clue}
            assets={assets}
            caption={isGrand ? (clue.kind === 'upload' ? 'THE MASTERMIND' : undefined) : label.trim() || undefined}
            pin={step === 'item' ? 'tape' : 'pin'}
            tilt={-1.5}
          />
        ) : (
          <div class="cb-slot-empty">
            <span>{busy ? 'Shrinking…' : step === 'person' ? 'Suspect Photo' : step === 'item' ? 'Clue Photo' : 'Mastermind Photo'}</span>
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
              <Upload aria-hidden="true" size={18} />
              <span>Upload</span>
            </button>
            <button
              type="button"
              class="btn btn-s cb-slot-btn"
              aria-label="Shuffle random card"
              disabled={busy}
              onClick={() => {
                play('pin');
                setTouchedLabel(false);
                send({ type: 'house', round: roundNum, step });
              }}
            >
              <Shuffle aria-hidden="true" size={18} />
              <span>Shuffle</span>
            </button>
          </div>
        )}
      </div>
      {!isGrand && !locked && (
        <input
          type="text"
          class="input cb-label-input"
          maxLength={MAX_LABEL_CHARS}
          placeholder={placeholder}
          aria-label={placeholder}
          value={label}
          onInput={(e) => {
            setTouchedLabel(true);
            setLabel((e.target as HTMLInputElement).value);
          }}
        />
      )}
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
              send({
                type: 'lockClue',
                round: roundNum,
                step,
                ...(isGrand ? {} : { label: label.trim() }),
              });
            }}
          >
            <Lock aria-hidden="true" size={20} />
            <span>{lockLabel}</span>
          </button>
        )}
      </div>
    </section>
  );
}

function toPlacedClues(live: LiveClue[]): PlacedClue[] {
  return live.map(({ idx, x, y, s, r }) => ({
    idx,
    x: Math.round(x),
    y: Math.round(y),
    s: Math.round(s * 100) / 100,
    r: Math.round(r),
  }));
}

function ConnectStep({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const task = view.you?.connectTask;
  const sent = !!view.you?.submitted;
  const [placed, setPlaced] = useState<LiveClue[]>([]);
  const [edges, setEdges] = useState<BoardEdge[]>([]);
  const nextZ = useRef(1);

  const cleanPlaced = toPlacedClues(placed);
  const allLinked = placed.length > 0 && isConnectedToSuspect(placed.map((p) => p.idx), edges);

  useDraft(
    { placed: cleanPlaced, edges },
    (d) => d.placed.length > 0 && send({ type: 'draft', round: 1, phase: 'connect', placed: d.placed, edges: d.edges }),
    {
      deadline: view.deadline,
      enabled: !sent && cleanPlaced.length > 0,
    },
  );

  const addFromTray = (idx: number) => {
    if (sent || placed.some((p) => p.idx === idx)) return;
    const spot = DEFAULT_CLUE_SPOTS[placed.length % DEFAULT_CLUE_SPOTS.length];
    play('pin');
    setPlaced([...placed, { idx, x: spot.x, y: spot.y, s: spot.s, r: spot.r, z: ++nextZ.current }]);
    setEdges([...edges, normalizeEdge(SUSPECT_NODE, idx)]);
  };

  return (
    <section class="cb-page cb-connect-page">
      <div class="cb-head">
        <RoundDots round={1} rounds={2} noun="Round" />
        <Timer deadline={view.deadline} total={view.connectMs} />
      </div>
      <p class="cb-instruct">Pin clues & wire red strings back to {task?.lead.label ?? 'the suspect'}.</p>
      {task && (
        <ConnectBoardEditor
          lead={task.lead}
          hand={task.hand}
          placed={placed}
          edges={edges}
          onChange={(nextPlaced, nextEdges) => {
            setPlaced(nextPlaced);
            setEdges(nextEdges);
          }}
          assets={assets}
          disabled={sent}
        />
      )}
      {!sent && task && (
        <div class="cb-tray" role="group" aria-label="Available suspect and clues">
          {task.hand.map((card, idx) => {
            const used = placed.some((p) => p.idx === idx);
            return (
              <button
                key={idx}
                type="button"
                class={`cb-tray-item${used ? ' is-used' : ''}`}
                disabled={used}
                onClick={() => addFromTray(idx)}
              >
                <div class="cb-tray-thumb">
                  <EvidencePhoto evidence={card.photo} assets={assets} />
                </div>
                <span class="cb-tray-label">{card.label}</span>
                {!used && <Plus size={14} class="cb-tray-plus" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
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
            disabled={!allLinked || !task}
            onClick={() => {
              if (allLinked) {
                play('pin');
                send({ type: 'connectBoard', round: 1, placed: cleanPlaced, edges });
              }
            }}
          >
            {placed.length > 0 && !allLinked ? 'Wire All Clues to Suspect' : 'Lock In Board'}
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
    enabled: !sent && strokes.length > 0,
  });

  return (
    <section class={`cb-page cb-mark-page${sent ? ' is-sent' : ''}`}>
      <div class="cb-head">
        <RoundDots round={1} rounds={2} noun="Round" />
        <Timer deadline={view.deadline} total={view.markMs} onExpire={submit} />
      </div>
      <p class="cb-instruct">Circle or draw arrows to prove the link.</p>
      {task && (
        <ZoomMarkBoard
          lead={task.lead}
          hand={task.hand}
          placed={task.placed}
          edges={task.edges}
          assets={assets}
          strokes={strokes}
          onChange={setStrokes}
          disabled={sent}
        />
      )}
      <div class="cb-dock">
        {sent ? (
          <>
            <DoneMark />
            {!lobby.screenConnected && <Done view={view} lobby={lobby} size="32px" />}
          </>
        ) : (
          <button
            type="button"
            class={`btn ${strokes.length ? 'btn-primary' : ''} btn-block`}
            onClick={submit}
          >
            {strokes.length ? 'Submit Marks' : 'Leave Unmarked'}
          </button>
        )}
      </div>
    </section>
  );
}

function WriteStep({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const [text, setText] = useState('');
  const sent = !!view.you?.submitted;
  const task = view.you?.writeTask;
  const clean = text.trim();

  useDraft(clean, (t) => send({ type: 'draft', round: 1, phase: 'write', text: t }), {
    deadline: view.deadline,
    enabled: !sent && !!task,
  });

  return (
    <section class="cb-page cb-write-page">
      <div class="cb-head">
        <RoundDots round={1} rounds={2} noun="Round" />
        <Timer deadline={view.deadline} total={view.writeMs} />
      </div>
      <p class="cb-instruct">Write a 1–2 sentence conspiracy explaining this board.</p>
      {task && (
        <div class="cb-write-preview">
          <CaseBoardStage
            lead={task.lead}
            hand={task.hand}
            placed={task.placed}
            edges={task.edges}
            assets={assets}
            markAsset={task.markAsset}
          />
        </div>
      )}
      <div class="cb-field">
        <textarea
          class="input cb-textarea"
          maxLength={MAX_STORY_CHARS}
          placeholder="What is really going on here?"
          aria-label="Conspiracy story"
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
                send({ type: 'writeStory', round: 1, text: clean });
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

function CaseVotePhone({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const cv = view.caseVote!;
  const showIdx = useShowIndex(view.revealAt, cv.showMs, cv.cases.length);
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
          <span class="eyebrow">Case {Math.max(1, showIdx + 1)} / {cv.cases.length}</span>
          <span class="eyebrow">Evidence Review</span>
        </div>
        {board && (
          <div class="cb-show-case" key={board.id}>
            <CaseBoardStage
              lead={board.lead}
              hand={board.hand}
              placed={board.placed}
              edges={board.edges}
              assets={assets}
              markAsset={board.markAsset}
              animateStrokes={1100}
            />
            <div class="cb-headline-card k-pop">
              <p class="cb-headline-text">{board.story}</p>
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
              <p class="cb-tally-headline">{c.story}</p>
              <div class="cb-tally-authors">
                {c.builder && <PlayerChip lobby={lobby} id={c.builder} size="24px" />}
                {c.annotator && <PlayerChip lobby={lobby} id={c.annotator} size="24px" />}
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
              <div class="cb-rank-mini-board">
                <CaseBoardStage
                  lead={c.lead}
                  hand={c.hand}
                  placed={c.placed}
                  edges={c.edges}
                  assets={assets}
                  markAsset={c.markAsset}
                />
              </div>
              <span class="cb-rank-headline">{c.story}</span>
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
      {!lobby.screenConnected && <TopCaseStrip topCases={view.topCases} />}
      <div class="cb-field">
        <textarea
          class="input cb-textarea"
          maxLength={MAX_STORY_CHARS}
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

function GrandVotePhone({ view, send, assets, lobby }: { view: CbView; send(a: CbAction): void; assets: AssetMap; lobby: Lobby }) {
  const grand = view.grand!;
  const theories = grand.theories ?? [];
  const showIdx = useShowIndex(view.revealAt, grand.showMs, theories.length);

  if (view.sub === 'show') {
    if (lobby.screenConnected) {
      return (
        <section class="cb-page cb-center-body">
          <LookUp lobby={lobby} words="Watch the Grandmasters" />
        </section>
      );
    }
    const cur = showIdx >= 0 ? theories[showIdx] : theories[0];
    return (
      <section class="cb-page">
        <div class="cb-head">
          <span class="eyebrow">Theory {Math.max(1, showIdx + 1)} / {theories.length}</span>
          <span class="eyebrow">Grandmaster #{cur?.num ?? 1}</span>
        </div>
        {cur && (
          <div class="cb-show-case" key={cur.id}>
            <div class="cb-master-preview">
              <EvidenceMedia evidence={cur.photo} assets={assets} stamp={`#${cur.num}`} pin="pin" />
            </div>
            <TopCaseStrip topCases={view.topCases} />
            <div class="cb-headline-card k-pop">
              <p class="cb-headline-text">“{cur.text}”</p>
            </div>
          </div>
        )}
      </section>
    );
  }

  const ownId = view.you?.ownTheoryId;
  const picked = view.you?.grandVote ?? null;
  const cols = theories.length > 4 ? 3 : 2;

  return (
    <section class="cb-page">
      <div class="cb-head">
        <RoundDots round={2} rounds={2} noun="Round" />
        <Timer deadline={view.deadline} total={GRAND_VOTE_MS} />
      </div>
      <p class="cb-instruct">Tap the winning Grandmaster photo.</p>
      <div
        class={`cb-photo-vote-grid${cols === 3 ? ' is-three' : ''}`}
        role="radiogroup"
        aria-label="Vote for Grandmaster"
      >
        {theories.map((t) => {
          const own = t.id === ownId;
          const chosen = picked === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={chosen}
              aria-label={`Grandmaster #${t.num}`}
              class={`cb-photo-vote-tile${chosen ? ' is-chosen' : ''}`}
              disabled={own || (picked !== null && !chosen)}
              onClick={() => {
                if (!own && picked === null) {
                  play('pin');
                  send({ type: 'grandVote', round: 2, choice: t.id });
                }
              }}
            >
              <EvidencePhoto evidence={t.photo} assets={assets} />
              <span class="cb-photo-vote-num">#{t.num}</span>
              {own && (
                <span class="cb-photo-vote-lock">
                  <Lock size={16} aria-label="Yours" />
                </span>
              )}
              {chosen && <span class="cb-photo-vote-pick">Your pick</span>}
            </button>
          );
        })}
      </div>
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
          showRanks
          zoomReveal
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
        <button type="button" class="btn btn-block" disabled={saving || !canon} onClick={() => void onSavePng()}>
          <Download aria-hidden="true" size={20} />
          <span>{saving ? 'Rendering…' : 'Save photo'}</span>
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
  showRanks = false,
  zoomReveal = false,
}: {
  topCases: CaseBoardView[];
  centerPhoto: EvidenceRef | null;
  assets: AssetMap;
  stamp?: string;
  showRanks?: boolean;
  zoomReveal?: boolean;
}) {
  const cols = Math.max(1, topCases.length);
  const xs = cols === 1 ? [50] : cols === 2 ? [25, 75] : [16.67, 50, 83.33];
  return (
    <div class="cb-web-viewport">
      <div class={`cb-web-board${zoomReveal ? ' is-zoom-reveal' : ''}`}>
        <svg class="cb-web-strings" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          {topCases.map((c, i) => (
            <line key={c.id} x1={50} y1={72} x2={xs[i]} y2={15} stroke="var(--cb-string)" stroke-width="0.55" />
          ))}
        </svg>
        <div class="cb-web-top-row" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {topCases.map((c, i) => (
            <div key={c.id} class="cb-web-cluster">
              <div class="cb-web-cluster-board">
                <CaseBoardStage
                  lead={c.lead}
                  hand={c.hand}
                  placed={c.placed}
                  edges={c.edges}
                  assets={assets}
                  markAsset={c.markAsset}
                  unboxed
                />
              </div>
              <div class="cb-note-card">
                <span class="cb-tape" aria-hidden="true" />
                {showRanks && <span class="cb-note-rank">#{i + 1}</span>}
                <p class="cb-note-text">{c.story}</p>
              </div>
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
    </div>
  );
}

function ScreenCaseVote({ view, assets, lobby }: { view: CbView; assets: AssetMap; lobby: Lobby }) {
  const cv = view.caseVote!;
  const showIdx = useShowIndex(view.revealAt, cv.showMs, cv.cases.length);
  useSfxCue(view.sub === 'show' ? showIdx : -1, (idx) => idx >= 0 && play('stamp', { delay: 950 }));

  if (view.sub === 'show') {
    const c = cv.cases[Math.max(0, showIdx)];
    return (
      <section class="cb-screen cb-mark-show-screen">
        <div class="cb-screen-top">
          <span class="eyebrow">Case {Math.max(1, showIdx + 1)} / {cv.cases.length}</span>
          <p class="g-title cb-screen-title">Built Conspiracies</p>
          <Timer deadline={view.deadline} total={cv.cases.length * cv.showMs} size="m" quiet />
        </div>
        {c && (
          <div class="cb-show-case-screen" key={c.id}>
            <div class="cb-show-board-hero">
              <CaseBoardStage
                lead={c.lead}
                hand={c.hand}
                placed={c.placed}
                edges={c.edges}
                assets={assets}
                markAsset={c.markAsset}
                animateStrokes={1100}
              />
            </div>
            <div class="cb-headline-card k-pop">
              <p class="cb-headline-text">{c.story}</p>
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
        <p class="g-title cb-screen-title">
          {isTally ? 'Top 3 Advance to Grandmaster' : 'Vote 1: Rank Your Top 3 Conspiracies'}
        </p>
        {!isTally && <Timer deadline={view.deadline} total={CASE_VOTE_MS} size="m" />}
      </div>
      <div class={`cb-board-grid${count > 3 ? ' is-two-rows' : ''}${count > 6 ? ' is-dense' : ''}`}>
        {cv.cases.map((c: CaseBoardView) => (
          <div
            key={c.id}
            class={`cb-board-tile${isTally && c.topRank ? ' is-win' : ''}${isTally && !c.topRank ? ' is-archived' : ''}`}
          >
            <div class="cb-tile-frame">
              {isTally && c.topRank && <span class="cb-stamp">#{c.topRank}</span>}
              <CaseBoardStage
                lead={c.lead}
                hand={c.hand}
                placed={c.placed}
                edges={c.edges}
                assets={assets}
                markAsset={c.markAsset}
              />
              <p class="cb-chin">{c.story}</p>
            </div>
            {isTally && (
              <div class="cb-tile-credit">
                <span class="cb-tile-authors">
                  {c.builder && <PlayerChip lobby={lobby} id={c.builder} size={u(3.2)} />}
                  {c.annotator && <PlayerChip lobby={lobby} id={c.annotator} size={u(3.2)} />}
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

function ScreenGrandVote({ view, assets, lobby }: { view: CbView; assets: AssetMap; lobby: Lobby }) {
  const grand = view.grand!;
  const theories = grand.theories ?? [];
  const showIdx = useShowIndex(view.revealAt, grand.showMs, theories.length);
  useSfxCue(view.sub === 'show' ? showIdx : -1, (idx) => idx >= 0 && play('stamp', { delay: 650 }));

  if (view.sub === 'show') {
    const cur = theories[Math.max(0, showIdx)];
    return (
      <section class="cb-screen cb-finale-screen">
        <div class="cb-screen-top">
          <span class="eyebrow">Theory {Math.max(1, showIdx + 1)} / {theories.length}</span>
          <p class="g-title cb-screen-title">Grandmaster #{cur?.num ?? 1}</p>
          <Timer deadline={view.deadline} total={theories.length * grand.showMs} size="m" quiet />
        </div>
        {cur && (
          <div class="cb-grand-showcase" key={cur.id}>
            <GrandBoardWeb
              topCases={view.topCases}
              centerPhoto={cur.photo}
              assets={assets}
              stamp={`#${cur.num}`}
              showRanks={false}
              zoomReveal
            />
          </div>
        )}
        {cur && (
          <div class="cb-canon-banner k-pop">
            <p class="cb-canon-quote">“{cur.text}”</p>
          </div>
        )}
      </section>
    );
  }

  return (
    <section class="cb-screen cb-mark-grid-screen">
      <div class="cb-screen-top">
        <RoundDots round={2} rounds={2} noun="Round" size={u(2.2)} />
        <p class="g-title cb-screen-title">Vote 2: Tap the Winning Photo on Your Phone</p>
        <Timer deadline={view.deadline} total={GRAND_VOTE_MS} size="m" />
      </div>
      <div class={`cb-grand-grid${theories.length > 4 ? ' is-many' : ''}${theories.length > 8 ? ' is-dense' : ''}`}>
        {theories.map((t) => (
          <div key={t.id} class="cb-grand-tile">
            <div class="cb-grand-tile-photo">
              <EvidencePhoto evidence={t.photo} assets={assets} />
              <span class="cb-photo-vote-num">#{t.num}</span>
            </div>
            <p class="cb-grand-tile-text">“{t.text}”</p>
          </div>
        ))}
      </div>
      <Done view={view} lobby={lobby} size={u(5.5)} />
    </section>
  );
}

// ---------- Root exports ----------

function Player({ view, send, assets: _a, lobby }: PlayerProps<CbView, CbAction>) {
  useCbCues(view);
  const assets = useAssets(assetIds(view));

  const body = (() => {
    switch (view.phase) {
      case 'drop-person':
        return <ClueDropStep view={view} send={send} assets={assets} lobby={lobby} step="person" />;
      case 'drop-item':
        return <ClueDropStep view={view} send={send} assets={assets} lobby={lobby} step="item" />;
      case 'connect':
        return <ConnectStep view={view} send={send} assets={assets} lobby={lobby} />;
      case 'mark':
        return <MarkStep view={view} send={send} assets={assets} lobby={lobby} />;
      case 'write':
        return <WriteStep view={view} send={send} assets={assets} lobby={lobby} />;
      case 'case-vote':
        return <CaseVotePhone view={view} send={send} assets={assets} lobby={lobby} />;
      case 'grand-photo':
        return <ClueDropStep view={view} send={send} assets={assets} lobby={lobby} step="grand" />;
      case 'grand-write':
        return <GrandWriteStep view={view} send={send} assets={assets} lobby={lobby} />;
      case 'grand-vote':
        return <GrandVotePhone view={view} send={send} assets={assets} lobby={lobby} />;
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
    case 'drop-person':
    case 'drop-item':
    case 'connect':
    case 'mark':
    case 'write': {
      const title =
        view.phase === 'drop-person'
          ? 'Upload a suspect and name them'
          : view.phase === 'drop-item'
            ? 'Upload a clue and title it'
            : view.phase === 'connect'
              ? 'Arrange clues & wire red strings'
              : view.phase === 'mark'
                ? 'Circle & arrow the board'
                : 'Write the 1–2 sentence conspiracy';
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
          ? 'Upload a new Mastermind photo behind all 3'
          : 'Write the Grand Story tying all 3 together';
      return (
        <section class="cb-screen cb-master-screen">
          <div class="cb-screen-top">
            <RoundDots round={2} rounds={2} noun="Round" size={u(2.2)} />
            <p class="g-title cb-screen-title">{title}</p>
            <Timer deadline={view.deadline} total={phaseTotalMs(view)} size="m" />
          </div>
          <GrandBoardWeb topCases={view.topCases} centerPhoto={null} assets={assets} showRanks />
          <Done view={view} lobby={lobby} size={u(5.5)} />
        </section>
      );
    }
    case 'grand-vote':
      return <ScreenGrandVote view={view} assets={assets} lobby={lobby} />;
    case 'finale':
    case 'done':
    default:
      return <FinaleView view={view} assets={assets} lobby={lobby} screen />;
  }
}

function Rules() {
  return (
    <RulesSheet
      story="Step softly into King Mustard's secret rumor chamber! Cast your friends or suspicious creatures as suspects, gather bizarre clues, pin them onto the corkboard, and prove who is secretly pulling every red string."
      how={[
        'Cast & Clues: Upload a suspect photo and name them, then upload a clue photo and title it.',
        'Connect: Arrange clues around a suspect and wire red strings so every clue traces back to them.',
        'Mark & Write: Draw red circles or arrows on another board, then write a 1–2 sentence conspiracy.',
        'Vote 1: Rank your top 3 conspiracies. Only the top 3 move on to the finale.',
        'Grandmaster: Upload one new Mastermind photo, tie all 3 conspiracies together, watch the showcase, and vote on the winning photo.',
      ]}
      scoring={[
        'Round 1 (Ranked Vote): +150 for 1st, +100 for 2nd, and +50 for 3rd choice for both the board builder and writer.',
        'Round 2 (Grandmaster): +200 for each vote your Grandmaster wins.',
      ]}
      note="Uploaded photos stay inside your room and vanish when it closes. Tap Shuffle on any photo slot to deal a random royal card."
    />
  );
}

export default { Player, Screen, Rules } satisfies ClientGameModule;
